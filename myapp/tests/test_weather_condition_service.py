"""Tests for weather condition classifier input ordering and output shape."""

import numpy as np
import pandas as pd
import pytest

from services.weather_condition_service import (
    WeatherConditionBundle,
    load_weather_condition_bundle,
    predict_weather_condition,
)


class FakeClassifier:
    classes_ = np.array(["Barish", "Cloudy", "Sunny"])

    def __init__(self):
        self.received_columns = None

    def predict(self, input_data):
        self.received_columns = list(input_data.columns)
        return np.array(["Sunny"])

    def predict_proba(self, input_data):
        return np.array([[0.1, 0.2, 0.7]])


def test_prediction_orders_features_and_returns_class_probabilities():
    model = FakeClassifier()
    bundle = WeatherConditionBundle(
        model=model,
        feature_columns=("humidity", "temperature"),
        classes=("Barish", "Cloudy", "Sunny"),
    )

    result = predict_weather_condition(
        {"temperature": 22.0, "humidity": 60.0},
        bundle,
    )

    assert model.received_columns == ["humidity", "temperature"]
    assert result == {
        "predicted_condition": "Sunny",
        "confidence": 70.0,
        "probabilities": {"Barish": 0.1, "Cloudy": 0.2, "Sunny": 0.7},
    }


def test_prediction_accepts_dataframe_and_reports_missing_features():
    bundle = WeatherConditionBundle(
        model=FakeClassifier(),
        feature_columns=("humidity", "temperature"),
        classes=("Barish", "Cloudy", "Sunny"),
    )

    with pytest.raises(ValueError, match="Missing features:"):
        predict_weather_condition(pd.DataFrame([{"temperature": 22.0}]), bundle)


def test_packaged_classifier_returns_all_saved_classes():
    bundle = load_weather_condition_bundle()

    result = predict_weather_condition(
        {column: 0.0 for column in bundle.feature_columns},
        bundle,
    )

    assert result["predicted_condition"] in bundle.classes
    assert set(result["probabilities"]) == set(bundle.classes)
    assert sum(result["probabilities"].values()) == pytest.approx(1.0, abs=0.001)
    assert result["confidence"] == pytest.approx(
        max(result["probabilities"].values()) * 100,
        abs=0.05,
    )
