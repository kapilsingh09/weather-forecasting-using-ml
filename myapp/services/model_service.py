"""Loading and inference helpers for the trained weather model."""

from dataclasses import dataclass
from pathlib import Path

import joblib
import numpy as np
import torch
from sklearn.preprocessing import StandardScaler

from models.weather_lstm import WeatherLSTM
from weather_api import FEATURE_COLS


ARTIFACT_DIR = Path(__file__).resolve().parent.parent / "lstm_weather_models"
MODEL_PATH = ARTIFACT_DIR / "weather_lstm.pth"
X_SCALER_PATH = ARTIFACT_DIR / "X_scaler.joblib"
Y_SCALER_PATH = ARTIFACT_DIR / "y_scaler.joblib"
CONFIG_PATH = ARTIFACT_DIR / "config.joblib"
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


@dataclass(frozen=True)
class ModelBundle:
    """Model and fitted preprocessors loaded once during application startup."""

    model: WeatherLSTM
    x_scaler: StandardScaler
    y_scaler: StandardScaler
    config: dict
    device: torch.device


def load_model_bundle() -> ModelBundle:
    """Load model files and fail startup if they are missing or incompatible."""
    required_paths = (CONFIG_PATH, X_SCALER_PATH, Y_SCALER_PATH, MODEL_PATH)
    missing_paths = [str(path) for path in required_paths if not path.is_file()]
    if missing_paths:
        raise RuntimeError(
            "Missing weather model artifacts: " + ", ".join(missing_paths)
        )

    config = joblib.load(CONFIG_PATH)
    x_scaler = joblib.load(X_SCALER_PATH)
    y_scaler = joblib.load(Y_SCALER_PATH)
    checkpoint = torch.load(
        MODEL_PATH,
        map_location=DEVICE,
        weights_only=True,
    )

    if config.get("feature_cols") != FEATURE_COLS:
        raise ValueError(
            "Feature order mismatch: model configuration does not match "
            "weather_api.FEATURE_COLS."
        )
    if config.get("sequence_length") != 24:
        raise ValueError("Expected sequence_length=24 in config.joblib.")
    if len(config.get("target_cols", [])) != 24:
        raise ValueError("Expected 24 target columns in config.joblib.")
    if x_scaler.n_features_in_ != len(FEATURE_COLS):
        raise ValueError(
            f"X scaler expects {x_scaler.n_features_in_} features; "
            f"{len(FEATURE_COLS)} are configured."
        )
    if y_scaler.n_features_in_ != 1:
        raise ValueError("Y scaler must be fitted to one temperature feature.")
    required_checkpoint_keys = {
        "model_state_dict",
        "input_size",
        "hidden1",
        "hidden2",
        "output_size",
        "dropout",
    }
    missing_keys = required_checkpoint_keys.difference(checkpoint)
    if missing_keys:
        raise ValueError(
            "Model checkpoint is missing values: " + ", ".join(sorted(missing_keys))
        )
    if checkpoint["input_size"] != len(FEATURE_COLS):
        raise ValueError("Checkpoint input size does not match configured features.")
    if checkpoint["output_size"] != len(config["target_cols"]):
        raise ValueError("Checkpoint output size does not match configured targets.")

    model = WeatherLSTM(
        input_size=checkpoint["input_size"],
        hidden1=checkpoint["hidden1"],
        hidden2=checkpoint["hidden2"],
        output_size=checkpoint["output_size"],
        dropout=checkpoint["dropout"],
    ).to(DEVICE)
    model.load_state_dict(checkpoint["model_state_dict"])
    model.eval()

    return ModelBundle(
        model=model,
        x_scaler=x_scaler,
        y_scaler=y_scaler,
        config=config,
        device=DEVICE,
    )


def predict_temperatures(
    sequence: np.ndarray,
    bundle: ModelBundle,
) -> np.ndarray:
    """Scale an input sequence, run the LSTM, and return Celsius predictions."""
    expected_shape = (24, len(FEATURE_COLS))
    if sequence.shape != expected_shape:
        raise ValueError(
            f"Invalid input shape: expected {expected_shape}, got {sequence.shape}."
        )
    if not np.isfinite(sequence).all():
        raise ValueError("The weather input contains missing or invalid values.")

    scaled = bundle.x_scaler.transform(sequence).astype(np.float32)
    model_input = torch.as_tensor(
        scaled,
        dtype=torch.float32,
        device=bundle.device,
    ).unsqueeze(0)

    with torch.inference_mode():
        scaled_predictions = bundle.model(model_input).cpu().numpy()

    predictions = bundle.y_scaler.inverse_transform(
        scaled_predictions.reshape(-1, 1)
    ).reshape(-1)
    if predictions.shape != (24,) or not np.isfinite(predictions).all():
        raise ValueError("The model returned invalid 24-hour predictions.")
    return predictions
