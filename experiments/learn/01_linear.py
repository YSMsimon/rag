from pathlib import Path

import matplotlib.pyplot as plt
import torch
from torch import nn

torch.manual_seed(0)

x = torch.rand(100, 1) * 10
noise = torch.randn(100, 1) * 0.5
y = 3 * x + 2 + noise

model = nn.Linear(in_features=1, out_features=1)
start_w = model.weight.item()
start_b = model.bias.item()

loss_fn = nn.MSELoss()
optimizer = torch.optim.SGD(model.parameters(), lr=0.01)

y_hat = model(x)
loss = loss_fn(y_hat, y)
loss.backward()
by_hand = (2 * (y_hat - y) * x ).mean()
optimizer.zero_grad()

losses = []
for epoch in range(1, 2001):
    y_hat = model(x)
    loss = loss_fn(y_hat, y)

    optimizer.zero_grad()
    loss.backward()
    optimizer.step()

    losses.append(loss.item())

end_w = model.weight.item()
end_b = model.bias.item()

line_x = [0, 10]
start_line = [start_w * value + start_b for value in line_x]
trained_line = [end_w * value + end_b for value in line_x]

figure, (left, right)= plt.subplots(1, 2, figsize=(11,4.5))
left.scatter(x.numpy(), y.numpy(), s=12, alpha=0.6, label="data")
left.plot(line_x, start_line, "--", color="gray", label=f"start: y = {start_w:.2f}x {start_b:+.2f}")
left.plot(line_x, trained_line, color="red", label=f"trained: y = {end_w:.2f}x {end_b:+.2f}")
left.set_xlabel("x")
left.set_ylabel("y")
left.set_title("Data and fitted line")
left.legend()

right.plot(range(1, len(losses) + 1), losses)
right.set_yscale("log")
right.set_xlabel("epoch")
right.set_ylabel("loss (log scale)")
right.set_title("Training loss")

figure.tight_layout()
image = Path(__file__).with_suffix(".png")
figure.savefig(image, dpi=120)
print(f"saved {image}")
plt.show()