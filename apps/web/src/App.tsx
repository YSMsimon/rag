import { Fragment, memo, useEffect, useMemo, useRef, useState } from "react"
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown"
import remarkGfm from "remark-gfm"
import { usePanelRef } from "react-resizable-panels"
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FileText,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Square,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  ChatContainerContent,
  ChatContainerRoot,
} from "@/components/ui/chat-container"
import { Markdown } from "@/components/ui/markdown"
import { Message, MessageContent } from "@/components/ui/message"
import {
  PromptInput,
  PromptInputAction,
  PromptInputActions,
  PromptInputTextarea,
} from "@/components/ui/prompt-input"
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable"
import { ScrollButton } from "@/components/ui/scroll-button"
import { SystemMessage } from "@/components/ui/system-message"
import { TextShimmer } from "@/components/ui/text-shimmer"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  Artifact,
  ArtifactAction,
  ArtifactActions,
  ArtifactClose,
  ArtifactContent,
  ArtifactHeader,
  ArtifactTitle,
} from "@/components/ai-elements/artifact"

type Citation = {n: number; chunkId: string; file: string; heading:string}
type StreamEvent = {name: string; data: string}
type ChunkContext = {
  chunkId: string
  file: string
  heading: string
  startLine: number
  endLine: number
  windowStart: number
  windowEnd: number
  text: string
}
type Phase = "idle" | "searching" | "streaming" | "done"
type HastNode = { type: string; value: string | undefined; children: HastNode[] | undefined }

const PROSE =
  "prose prose-sm max-w-none prose-code:rounded prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 prose-code:font-normal prose-code:before:content-none prose-code:after:content-none prose-pre:bg-muted prose-pre:text-foreground [&_pre_code]:bg-transparent [&_pre_code]:p-0"

function headingParts(heading: string): string[] {
  return heading.split(" > ")
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function textOf(node: HastNode | undefined): string {
  if (node === undefined) {
    return ""
  }
  if (node.type === "text" && node.value !== undefined) {
    return node.value
  }
  let text = ""
  if (node.children !== undefined) {
    for (const child of node.children) {
      text = text + textOf(child)
    }
  }
  return text
}

// Each heading gets a data-slug so the breadcrumb can scroll to it
function headingWithSlug(tag: "h1" | "h2" | "h3" | "h4") {
  return function Heading({ node, children }: React.ComponentProps<"h1"> & ExtraProps) {
    const Tag = tag
    return <Tag data-slug={slugify(textOf(node as unknown as HastNode | undefined))}>{children}</Tag>
  }
}

const DOC_COMPONENTS: Partial<Components> = {
  h1: headingWithSlug("h1"),
  h2: headingWithSlug("h2"),
  h3: headingWithSlug("h3"),
  h4: headingWithSlug("h4"),
}

const DocMarkdown = memo(function DocMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={DOC_COMPONENTS}>
      {text}
    </ReactMarkdown>
  )
})

// "[4][5]" becomes "[4,5](#cite-4-5)" so Markdown hands it to our link renderer
function linkCitations(text: string): string {
  return text.replace(/((?:\[\d+\])+)/g, (group) => {
    const numbers: string[] = []
    for (const match of group.matchAll(/\d+/g)) {
      numbers.push(match[0])
    }
    return `[${numbers.join(",")}](#cite-${numbers.join("-")})`
  })
}

// One event from the server looks like:
// event: delta
// data: {"text":"..."}
function parseEvent(raw: string): StreamEvent {
  let name = ""
  let data = ""
  for (const line of raw.split("\n")) {
    const colon = line.indexOf(":")
    if (colon === -1) {
      continue
    }
    const field = line.slice(0, colon)
    let value = line.slice(colon + 1)
    // The space after the colon is optional: "data: x" and "data:x" mean the same
    if (value.startsWith(" ")) {
      value = value.slice(1)
    }
    if (field === "event") {
      name = value
    } else if (field === "data") {
      data = value
    }
  }
  return { name, data }
}

// Node's docs use HTML comments, anchors and reference links that only make sense in the full repo
function cleanMarkdown(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<a id="[^"]*"><\/a>/g, "")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/^\[[^\]]+\]:\s.*$/gm, "")
}

// The window starts at line windowStart of the file, so file line L is lines[L - windowStart]
function splitWindow(context: ChunkContext) {
  const lines = context.text.split("\n")
  const chunkFrom = context.startLine - context.windowStart
  const chunkTo = context.endLine - context.windowStart + 1
  return {
    before: cleanMarkdown(lines.slice(0, chunkFrom).join("\n")),
    chunk: cleanMarkdown(lines.slice(chunkFrom, chunkTo).join("\n")),
    after: cleanMarkdown(lines.slice(chunkTo).join("\n")),
  }
}

export default function App() {
  const [input, setInput] = useState("")
  const [question, setQuestion] = useState("")
  const [phase, setPhase] = useState<Phase>("idle")
  const [sources, setSources] = useState<Citation[]>([])
  const [answer, setAnswer] = useState("")
  const [error, setError] = useState("")
  const [selected, setSelected] = useState<number | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [chatOpen, setChatOpen] = useState(true)
  const sourcesPanel = usePanelRef()
  const chatPanel = usePanelRef()
  const controller = useRef<AbortController | null>(null)

  const busy = phase === "searching" || phase === "streaming"

  function togglePanel() {
    const panel = sourcesPanel.current
    if (panel === null) {
      return
    }
    if (panel.isCollapsed()) {
      panel.expand()
    } else {
      panel.collapse()
    }
  }

  function showChat() {
    const panel = chatPanel.current
    if (panel !== null && panel.isCollapsed()) {
      panel.expand()
    }
  }

  function openSource(n: number) {
    setSelected(n)
    const panel = sourcesPanel.current
    if (panel !== null && panel.isCollapsed()) {
      panel.expand()
    }
  }

  async function ask(text: string){
    const q = text.trim()
    if (q === ""){
      return
    }
    const current = new AbortController()
    controller.current = current
    setQuestion(q)
    setInput("")
    setPhase("searching")
    setSources([])
    setAnswer("")
    setError("")
    setSelected(null)
    try{
      const response = await fetch("/api/ask/stream", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({ question:q }),
        signal: current.signal,
      })
      if (!response.ok){
        throw new Error(`The server answered ${response.status}`)
      }
      if (response.body === null){
        throw new Error("The server sent no stream")
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      while (true){
        const chunk = await reader.read()
        if (chunk.done){
          break
        }
        buffer = buffer + decoder.decode(chunk.value, { stream: true })
        // Events end with a blank line. The last piece may be cut off, so keep it for the next round
        const events = buffer.split("\n\n")
        buffer = events[events.length - 1]
        for (const raw of events.slice(0, -1)){
          handleEvent(parseEvent(raw))
        }
      }
      setPhase("done")
    } catch(err){
      if (current.signal.aborted){
        return
      }
      let message = "Something went wrong"
      if (err instanceof Error){
        message = err.message
      }
      setError(message)
      setPhase("done")
    }
  }

  function handleEvent(event: StreamEvent){
    if (event.name === "delta"){
      const data = JSON.parse(event.data) as { text: string }
      setPhase("streaming")
      // previous is the newest answer, not the empty one this ask() started with
      setAnswer((previous) => previous + data.text)
    } else if (event.name === "done"){
      const data = JSON.parse(event.data) as { sources: Citation[] }
      setSources(data.sources)
    } else if (event.name === "error"){
      const data = JSON.parse(event.data) as { error: string }
      throw new Error(data.error)
    }
  }

  function submit() {
    if (busy) {
      if (controller.current !== null){
        controller.current.abort()
      }
      setPhase("done")
    } else {
      ask(input)
    }
  }

  // One clickable chip per cited source: click opens the document at that part
  const answerComponents: Partial<Components> = {
    a: ({ href, children }) => {
      if (href !== undefined && href.startsWith("#cite-")) {
        const chips: React.ReactNode[] = []
        for (const part of href.slice("#cite-".length).split("-")) {
          const doc = sources.find((s) => s.n === Number(part))
          if (doc !== undefined) {
            chips.push(
              <Badge
                key={doc.n}
                asChild
                variant="outline"
                className="ml-1 cursor-pointer gap-1 border-amber-300 bg-amber-50 align-middle font-normal text-amber-900 hover:bg-amber-100"
              >
                <button type="button" onClick={() => openSource(doc.n)}>
                  <FileText />
                  {doc.file}
                </button>
              </Badge>,
            )
          }
        }
        // While the answer streams, sources are not here yet, so show the plain number
        if (chips.length === 0) {
          return <span className="text-muted-foreground">[{children}]</span>
        }
        return <>{chips}</>
      }
      return (
        <a href={href} target="_blank" rel="noreferrer">
          {children}
        </a>
      )
    },
  }

  let sendLabel = "Send"
  let sendIcon = <ArrowRight />
  if (busy) {
    sendLabel = "Stop"
    sendIcon = <Square className="fill-[hsl(25_95%_53%)]" />
  }

  let panelLabel = "Hide sources"
  let PanelIcon = PanelRightClose
  if (!panelOpen) {
    panelLabel = "Show sources"
    PanelIcon = PanelRightOpen
  }

  // Shown in the sources panel header only while the chat is collapsed
  let chatButton: React.ReactNode = null
  if (!chatOpen) {
    chatButton = <ArtifactAction tooltip="Show chat" icon={PanelLeftOpen} onClick={showChat} />
  }

  // prompt-kit's Mistral example, without the attachment and tool buttons
  const promptBox = (
    <PromptInput
      value={input}
      onValueChange={setInput}
      isLoading={busy}
      onSubmit={submit}
      className="bg-background border-border relative w-full rounded border p-1.5 shadow-lg"
    >
      <PromptInputTextarea
        disableAutosize
        placeholder="Find information in your documents"
        className="text-[16px] placeholder:text-[16px] md:text-[16px]"
      />
      <PromptInputActions className="flex h-10 items-center justify-end gap-2">
        <PromptInputAction
          delayDuration={0}
          className="duration-0 data-[state=closed]:duration-0"
          tooltip={sendLabel}
        >
          <Button
            variant="ghost"
            size="icon"
            aria-label={sendLabel}
            className="h-10 w-10 rounded-none bg-[hsl(26_100%_92%)] p-1 text-[hsl(25_95%_53%)] hover:bg-[hsl(26_100%_92%)] hover:text-[hsl(25_95%_53%)] [&_svg]:size-5 [&_svg]:text-[hsl(25_95%_53%)] [&_svg]:hover:text-[hsl(25_95%_53%)]"
            onClick={submit}
            disabled={input.trim() === "" && !busy}
          >
            {sendIcon}
          </Button>
        </PromptInputAction>
      </PromptInputActions>
    </PromptInput>
  )

  return (
    <ResizablePanelGroup orientation="horizontal" className="h-full">
      <ResizablePanel
        panelRef={chatPanel}
        defaultSize="58%"
        minSize="25%"
        collapsible
        collapsedSize="0%"
        onResize={(size) => setChatOpen(size.asPercentage > 0)}
      >
        <div className="relative h-full">
          <div className="absolute top-3 right-3 z-10">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={panelLabel} onClick={togglePanel}>
                  <PanelIcon className="size-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="left">{panelLabel}</TooltipContent>
            </Tooltip>
          </div>

          {phase === "idle" && (
            <div className="mx-auto flex h-full max-w-2xl flex-col justify-center gap-6 px-6">
              <h1 className="text-center text-3xl font-semibold tracking-tight">
                What are you looking for?
              </h1>
              {promptBox}
            </div>
          )}

          {phase !== "idle" && (
            <div className="flex h-full flex-col">
              <ChatContainerRoot className="relative min-h-0 flex-1">
                <ChatContainerContent className="mx-auto max-w-2xl gap-6 px-6 py-8">
                  <Message className="justify-end">
                    <MessageContent>{question}</MessageContent>
                  </Message>

                  <div className="space-y-4">
                    {error !== "" && (
                      <SystemMessage variant="error">{error}</SystemMessage>
                    )}
                    {phase === "searching" && (
                      <TextShimmer className="text-sm">Searching…</TextShimmer>
                    )}
                    {answer !== "" && (
                      <Markdown key={sources.length} className={PROSE} components={answerComponents}>
                        {linkCitations(answer)}
                      </Markdown>
                    )}
                  </div>
                </ChatContainerContent>
                <div className="absolute right-6 bottom-4">
                  <ScrollButton />
                </div>
              </ChatContainerRoot>
              <div className="mx-auto w-full max-w-2xl px-6 pb-6">{promptBox}</div>
            </div>
          )}
        </div>
      </ResizablePanel>

      <ResizableHandle
        withHandle
        className="w-2 bg-transparent transition-colors after:w-4 data-[separator=hover]:bg-muted data-[separator=active]:bg-muted [&>div]:h-12 [&>div]:w-1.5 [&>div]:bg-muted-foreground/40 [&>div]:transition-colors data-[separator=hover]:[&>div]:bg-muted-foreground/70 data-[separator=active]:[&>div]:bg-foreground/70"
      />

      <ResizablePanel
        panelRef={sourcesPanel}
        defaultSize="42%"
        minSize="28%"
        collapsible
        collapsedSize="0%"
        onResize={(size) => setPanelOpen(size.asPercentage > 0)}
      >
        <div className="h-full p-3 pl-1.5">
          <SourcePanel
            sources={sources}
            selected={selected}
            visible={panelOpen}
            onSelect={setSelected}
            extraAction={chatButton}
          />
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
type SourcePanelProps = {
  sources: Citation[]
  selected: number | null
  visible: boolean
  onSelect: (n: number | null) => void
  extraAction: React.ReactNode
}

function SourcePanel({ sources, selected, visible, onSelect, extraAction }: SourcePanelProps) {
  if (sources.length === 0) {
    return (
      <Artifact className="h-full">
        <ArtifactHeader>
          <ArtifactTitle>Sources</ArtifactTitle>
          <ArtifactActions>{extraAction}</ArtifactActions>
        </ArtifactHeader>
        <ArtifactContent className="text-muted-foreground flex flex-col items-center justify-center gap-2 text-center text-sm">
          <FileText className="size-8" />
          <p>Cited sources show up here.</p>
          <p>Click a citation to open the document at the part it came from.</p>
        </ArtifactContent>
      </Artifact>
    )
  }

  if (selected === null) {
    return (
      <Artifact className="h-full">
        <ArtifactHeader>
          <ArtifactTitle>Sources</ArtifactTitle>
          <ArtifactActions>{extraAction}</ArtifactActions>
        </ArtifactHeader>
        <ArtifactContent className="space-y-1 p-2">
          {sources.map((s) => (
            <Button
              key={s.n}
              variant="ghost"
              className="h-auto w-full justify-start gap-3 py-2 text-left"
              onClick={() => onSelect(s.n)}
            >
              <span className="text-muted-foreground w-4 tabular-nums">{s.n}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium">{s.file}</div>
                <div className="text-muted-foreground truncate text-xs font-normal">
                  {s.heading}
                </div>
              </div>
            </Button>
          ))}
        </ArtifactContent>
      </Artifact>
    )
  }

  const index = sources.findIndex((s) => s.n === selected)
  if (index === -1) {
    return null
  }
  const citation = sources[index]

  // Cited numbers can have gaps (2, 5), so prev and next go by position in the list
  let prev: number | null = null
  if (index > 0) {
    prev = sources[index - 1].n
  }
  let next: number | null = null
  if (index < sources.length - 1) {
    next = sources[index + 1].n
  }

  return (
    <DocumentViewer
      key={citation.chunkId}
      citation={citation}
      prev={prev}
      next={next}
      visible={visible}
      onSelect={onSelect}
      extraAction={extraAction}
    />
  )
}

type DocumentViewerProps = {
  citation: Citation
  prev: number | null
  next: number | null
  visible: boolean
  onSelect: (n: number | null) => void
  extraAction: React.ReactNode
}

function DocumentViewer({ citation, prev, next, visible, onSelect, extraAction }: DocumentViewerProps) {
  const contentRef = useRef<HTMLDivElement>(null)
  const chunkRef = useRef<HTMLDivElement>(null)
  const [context, setContext] = useState<ChunkContext | null>(null)
  const [loadError, setLoadError] = useState("")

  // Load the cited chunk and the lines around it. Leaving this source cancels the request
  useEffect(() => {
    const current = new AbortController()
    async function load() {
      try {
        const response = await fetch(`/api/chunks/${citation.chunkId}/context`, {
          signal: current.signal,
        })
        if (!response.ok) {
          throw new Error(`The server answered ${response.status}`)
        }
        const data = (await response.json()) as ChunkContext
        setContext(data)
      } catch (err) {
        if (current.signal.aborted) {
          return
        }
        let message = "Could not load this source"
        if (err instanceof Error) {
          message = err.message
        }
        setLoadError(message)
      }
    }
    load()
    return () => current.abort()
  }, [citation.chunkId])

  const parts = useMemo(() => {
    if (context === null) {
      return null
    }
    return splitWindow(context)
  }, [context])

  // Scroll to the cited part once it has loaded, and again when the panel reopens
  useEffect(() => {
    if (!visible) {
      return
    }
    const frame = window.requestAnimationFrame(() => {
      if (chunkRef.current !== null) {
        chunkRef.current.scrollIntoView({ block: "start" })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [parts, visible])

  function scrollToTop() {
    if (contentRef.current !== null) {
      contentRef.current.scrollIntoView({ block: "start", behavior: "smooth" })
    }
  }

  // Scrolls to the heading with this text that comes last before the cited chunk
  function scrollToHeading(text: string) {
    const content = contentRef.current
    const chunk = chunkRef.current
    if (content === null || chunk === null) {
      return
    }
    const matches = content.querySelectorAll(`[data-slug="${slugify(text)}"]`)
    let target: Element | null = null
    for (const match of matches) {
      if (chunk.compareDocumentPosition(match) & Node.DOCUMENT_POSITION_PRECEDING) {
        target = match
      }
    }
    if (target === null && matches.length > 0) {
      target = matches[0]
    }
    if (target !== null) {
      target.scrollIntoView({ block: "start", behavior: "smooth" })
    }
  }

  let body: React.ReactNode = <TextShimmer className="text-sm">Loading source…</TextShimmer>
  if (loadError !== "") {
    body = <SystemMessage variant="error">{loadError}</SystemMessage>
  } else if (parts !== null) {
    body = (
      <div ref={contentRef}>
        <div className={PROSE}>
          <DocMarkdown text={parts.before} />
        </div>
        <div
          ref={chunkRef}
          className="-mx-3 my-4 scroll-mt-20 rounded-md border-l-2 border-amber-500 bg-amber-50 px-3 py-1"
        >
          <div className={PROSE}>
            <DocMarkdown text={parts.chunk} />
          </div>
        </div>
        <div className={PROSE}>
          <DocMarkdown text={parts.after} />
        </div>
      </div>
    )
  }

  return (
    <Artifact className="h-full">
      <ArtifactHeader className="items-start gap-2">
        <Breadcrumb className="min-w-0">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <button
                  type="button"
                  className="text-foreground flex cursor-pointer items-center gap-1.5 font-medium"
                  onClick={scrollToTop}
                >
                  <FileText className="size-4" />
                  {citation.file}
                </button>
              </BreadcrumbLink>
            </BreadcrumbItem>
            {headingParts(citation.heading).map((part, i) => (
              <Fragment key={i}>
                <BreadcrumbSeparator />
                <BreadcrumbItem className="min-w-0">
                  <BreadcrumbLink asChild>
                    <button
                      type="button"
                      className="max-w-56 cursor-pointer truncate text-left"
                      onClick={() => scrollToHeading(part)}
                    >
                      {part}
                    </button>
                  </BreadcrumbLink>
                </BreadcrumbItem>
              </Fragment>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
        <ArtifactActions>
          {extraAction}
          <ArtifactAction
            tooltip="Previous source"
            icon={ChevronLeft}
            disabled={prev === null}
            onClick={() => onSelect(prev)}
          />
          <ArtifactAction
            tooltip="Next source"
            icon={ChevronRight}
            disabled={next === null}
            onClick={() => onSelect(next)}
          />
          <ArtifactClose onClick={() => onSelect(null)} />
        </ArtifactActions>
      </ArtifactHeader>
      <ArtifactContent className="px-6">{body}</ArtifactContent>
    </Artifact>
  )
}
