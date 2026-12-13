from pathlib import Path

import matplotlib.pyplot as plt
import torch
from torch import nn

torch.manual_seed(0)
n = 500

right_bm25 = (torch.randn(n) * 4 + 14).clamp(min=0)
right_cosine = torch.randn(n) * 0.1 + 0.7
wrong_bm25 = (torch.randn(n) * 4 + 8).clamp(min=0)
wrong_cosine = torch.randn(n) * 0.1 + 0.5

bm25 = torch.cat([right_bm25, wrong_bm25])
cosine = torch.cat([right_cosine, wrong_cosine])
features = torch.stack([bm25, cosine], dim=1)
labels = torch.cat([torch.ones(n), torch.zeros(n)]).unsqueeze(1)

order = torch.randperm(2*n)
features = features[order]
labels = labels[order]
raw_train_x = features[:800]
raw_val_x = features[800:]
train_y = labels[:800]
val_y = labels[800: ]

mean = raw_train_x.mean(dim=0)
std = raw_train_x.std(dim=0)
train_x = (raw_train_x - mean) / std
val_x = (raw_val_x - mean) / std

def train(x, y, lr, epochs):
    model = nn.Linear(in_features=2, out_features=1)
    loss_fn = nn.BCEWithLogitsLoss()
    optimizer = torch.optim.SGD(model.parameters(), lr=lr)
    losses = []
    for epoch in range(epochs):
        logits = model(x)
        loss = loss_fn(logits, y)
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()

        losses.append(loss.item())
    return model, losses

def accuracy(model, x, y):
    with torch.no_grad():
        probabilities = torch.sigmoid(model(x))
        predictions = (probabilities > 0.5).float()
        return (predictions == y).float().mean().item()


raw_model, raw_losses = train(raw_train_x, train_y, lr=0.1, epochs=500)
model, losses = train(train_x, train_y, lr=0.1, epochs=500)
w_bm25 = model.weight[0, 0].item()
w_cosine = model.weight[0, 1].item()
b = model.bias.item()
candidates = torch.tensor([[15.0, 0.55], [9.0, 0.72], [7.0, 0.45]])
with torch.no_grad():
    scores = torch.sigmoid(model((candidates - mean) / std)).squeeze(1)
for index in torch.argsort(scores, descending=True).tolist():
    bm25_value, cosine_value = candidates[index].tolist()
figure, (left, right) = plt.subplots(1, 2, figsize=(11, 4.5))
is_right = val_y.squeeze(1) == 1
is_wrong = val_y.squeeze(1) == 0
left.scatter(raw_val_x[is_right, 0], raw_val_x[is_right, 1], s=12, alpha=0.6, label="right section")
left.scatter(raw_val_x[is_wrong, 0], raw_val_x[is_wrong, 1], s=12, alpha=0.6, label="wrong section")
line_bm25 = torch.tensor([0.0, 25.0])
s1 = (line_bm25 - mean[0]) / std[0]
s2 = -(w_bm25 * s1 + b) / w_cosine
line_cosine = s2 * std[1] + mean[1]
left.plot(line_bm25, line_cosine, color="black", label="p = 0.5")
left.set_xlabel("BM25 score")
left.set_ylabel("cosine")
left.set_title("Validation rows and the decision boundary")
left.legend()

right.plot(raw_losses, label="raw features")
right.plot(losses, label="standardized features")
right.set_xlabel("epoch")
right.set_ylabel("loss")
right.set_title("Training loss, same learning rate")
right.legend()

figure.tight_layout()
image = Path(__file__).with_suffix(".png")
figure.savefig(image, dpi=120)
plt.show()