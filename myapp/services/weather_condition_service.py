"""Loading and inference helpers for the next-hour weather classifier."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import pandas as pd

from weather_api import WEATHER_CONDITION_FEATURE_COLS


ARTIFACT_PATH = (
    Path(__file__).resolve().parent.parent
    / "lbgm_weather_models"
    / "weather_condition_lgbm_v1.pkl"
)


@dataclass(frozen=True)
class WeatherConditionBundle:
    """Classifier and its ordered input schema, loaded once at startup."""

    model: Any
    feature_columns: tuple[str, ...]
    classes: tuple[str, ...]


def load_weather_condition_bundle() -> WeatherConditionBundle:
    """Load the classifier artifact and reject incompatible feature schemas."""
    if not ARTIFACT_PATH.is_file():
        raise RuntimeError(f"Missing weather condition model artifact: {ARTIFACT_PATH}")

    artifact = joblib.load(ARTIFACT_PATH)
    required_keys = {"model", "feature_columns", "classes"}
    missing_keys = required_keys.difference(artifact)
    if missing_keys:
        raise ValueError(
            "Weather condition model artifact is missing values: "
            + ", ".join(sorted(missing_keys))
        )

    feature_columns = tuple(artifact["feature_columns"])
    classes = tuple(str(label) for label in artifact["classes"])
    model = artifact["model"]

    if feature_columns != tuple(WEATHER_CONDITION_FEATURE_COLS):
        raise ValueError(
            "Weather condition model feature order does not match "
            "weather_api.WEATHER_CONDITION_FEATURE_COLS."
        )
    if tuple(str(label) for label in model.classes_) != classes:
        raise ValueError(
            "Weather condition model classes do not match the saved class labels."
        )

    return WeatherConditionBundle(
        model=model,
        feature_columns=feature_columns,
        classes=classes,
    )


def predict_weather_condition(
    input_data: dict[str, Any] | pd.DataFrame,
    bundle: WeatherConditionBundle,
) -> dict[str, Any]:
    """Classify the next-hour condition and return confidence per class."""
    if isinstance(input_data, dict):
        input_data = pd.DataFrame([input_data])

    missing = set(bundle.feature_columns).difference(input_data.columns)
    if missing:
        raise ValueError(f"Missing features: {sorted(missing)}")

    ordered_input = input_data.loc[:, list(bundle.feature_columns)]
    prediction = str(bundle.model.predict(ordered_input)[0])
    probabilities = bundle.model.predict_proba(ordered_input)[0]
    if len(probabilities) != len(bundle.classes):
        raise ValueError(
            "Weather condition model returned a probability count that "
            "does not match its saved classes."
        )

    return {
        "predicted_condition": prediction,
        "confidence": round(float(max(probabilities)) * 100, 2),
        "probabilities": {
            label: round(float(probability), 4)
            for label, probability in zip(bundle.classes, probabilities)
        },
    }
