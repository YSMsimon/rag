from pathlib import Path
import matplotlib.pyplot as plt
import torch
from torch import nn

torch.manual_seed(0)

n=500
inner_angle = torch.rand(n) * 2 * torch.pi
inner_radius = torch.rand(n)
outer_angle = torch.rand(n) * 2 * torch.pi
outer_radius = torch.rand(n) + 1.2

inner = torch.stack([inner_radius * torch.cos(inner_angle), inner_radius * torch.sin(inner_angle)], dim=1)
outer = torch.stack([outer_radius * torch.cos(outer_angle), outer_radius * torch.sin(outer_angle)], dim=1)
features = torch.cat([inner, outer]) + torch.randn(2 * n, 2) * 0.15
labels = torch.cat([torch.ones(n), torch.zeros(n)]).unsqueeze(1)

order = torch.randperm(2 * n)
features = features[order]
labels = labels[order]
train_x = features[:800]
val_x = features[800:]
train_y = labels[:800]
val_y = labels[800:]

def train(model, x, y, lr, epochs):
    loss_fn = nn.BCEWithLogitsLoss()
    optimizer = torch.optim.SGD(model.parameters(), lr=lr)
    losses=[]
    for epoch in range(epochs):
        logits = model(x)
        loss = loss_fn(logits, y)
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()

        losses.append(loss.item())
    return losses

def accuracy(model, x, y):
    with torch.no_grad():
        predictions = (torch.sigmoid(model(x)) > 0.5).float()
        return (predictions == y).float().mean().item()

logistic = nn.Linear(in_features=2, out_features=1)
network = nn.Sequential(
    nn.Linear(in_features=2, out_features=16),
    nn.ReLU(),
    nn.Linear(in_features=16, out_features=1),
)
for name4, model in [("logistic", logistic), ("network", network)]:
    count = sum(parameter.numel() for parameter in model.parameters())

logistic_losses = train(logistic, train_x, train_y, lr=0.1, epochs=2000)
network_losses = train(network, train_x, train_y, lr=0.1, epochs=2000)

with torch.no_grad():
    hidden = network[1](network[0](train_x))
active_units = (hidden > 0).any(dim=0).sum().item()

grid_x, grid_y = torch.meshgrid(torch.linspace(-3, 3, 200), torch.linspace(-3, 3, 200), indexing="xy")
grid_points = torch.stack([grid_x.flatten(), grid_y.flatten()], dim=1)
with torch.no_grad():
    logistic_p = torch.sigmoid(logistic(grid_points)).reshape(200, 200)
    network_p = torch.sigmoid(network(grid_points)).reshape(200, 200)
    unit_scores = network[0](grid_points)

is_inner = val_y.squeeze(1) == 1
is_outer = val_y.squeeze(1) == 0
figure, axes = plt.subplots(2, 2, figsize=(11, 10))

def draw_regions(axis, probabilities, title):
    axis.contourf(grid_x, grid_y, probabilities, levels=[0, 0.5, 1], colors=["#f6d5c4", "#c8dcf0"])
    axis.contour(grid_x, grid_y, probabilities, levels=[0.5], colors="black")
    axis.scatter(val_x[is_inner, 0], val_x[is_inner, 1], s=10, label="class 1 (middle)")
    axis.scatter(val_x[is_outer, 0], val_x[is_outer, 1], s=10, label="class 0 (ring)")
    axis.set_title(title)
    axis.set_xlabel("feature 1")
    axis.set_ylabel("feature 2")
    axis.set_aspect("equal")
    axis.legend(loc="upper right")

draw_regions(axes[0, 0], logistic_p, f"Logistic regression: validation accuracy {accuracy(logistic, val_x, val_y):.3f}")
draw_regions(axes[0, 1], network_p, f"Network: validation accuracy {accuracy(network, val_x, val_y):.3f}")

axis = axes[1, 0]
for unit in range(16):
    axis.contour(grid_x, grid_y, unit_scores[:, unit].reshape(200, 200), levels=[0], colors="gray", linewidths=1)
axis.contour(grid_x, grid_y, network_p, levels=[0.5], colors="black", linewidths=2)
axis.set_title("Gray: where each hidden unit switches on\nBlack: the network's boundary")
axis.set_xlabel("feature 1")
axis.set_ylabel("feature 2")
axis.set_aspect("equal")

axis = axes[1, 1]
axis.plot(logistic_losses, label="logistic regression")
axis.plot(network_losses, label="network")
axis.set_title("Training loss")
axis.set_xlabel("epoch")
axis.set_ylabel("loss")
axis.legend()

figure.tight_layout()
image = Path(__file__).with_suffix(".png")
figure.savefig(image, dpi=110)
print(f"saved {image}")
plt.show()