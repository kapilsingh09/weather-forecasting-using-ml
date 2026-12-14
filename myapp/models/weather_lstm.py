"""LSTM network architecture for multi-step temperature forecasts."""

import torch
import torch.nn as nn


class WeatherLSTM(nn.Module):
    """Two-layer LSTM that forecasts 24 temperatures from hourly features."""

    def __init__(
        self,
        input_size: int = 18,
        hidden1: int = 128,
        hidden2: int = 64,
        output_size: int = 24,
        dropout: float = 0.2,
    ) -> None:
        super().__init__()
        self.lstm1 = nn.LSTM(
            input_size=input_size,
            hidden_size=hidden1,
            batch_first=True,
        )
        self.dropout = nn.Dropout(dropout)
        self.lstm2 = nn.LSTM(
            input_size=hidden1,
            hidden_size=hidden2,
            batch_first=True,
        )
        self.fc = nn.Linear(hidden2, output_size)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        output, _ = self.lstm1(x)
        output = self.dropout(output)
        output, _ = self.lstm2(output)
        return self.fc(output[:, -1, :])
