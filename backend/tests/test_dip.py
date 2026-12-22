import numpy as np
from app.services.dip_service import (
    apply_denoising,
    apply_edge_detection,
    apply_enhancement,
    apply_histogram,
    apply_segmentation,
    compute_metrics,
)


def _sample_image() -> np.ndarray:
    img = np.zeros((64, 64, 3), dtype=np.uint8)
    img[:, :32] = (40, 80, 120)
    img[:, 32:] = (200, 160, 100)
    return img


def test_enhancement_changes_pixels():
    img = _sample_image()
    out = apply_enhancement(img, {"brightness": 25, "contrast": 10, "gamma": 1.2})
    assert out.shape == img.shape
    metrics = compute_metrics(img, out)
    assert metrics["mse"] > 0
    assert not metrics["isIdentical"]


def test_histogram_clahe_preserves_shape():
    img = _sample_image()
    out = apply_histogram(img, {"method": "clahe", "clipLimit": 2.0, "tileGridSize": 4})
    assert out.shape == img.shape


def test_denoising_gaussian_and_median():
    img = _sample_image()
    assert apply_denoising(img, {"method": "gaussian", "kernelSize": 3}).shape == img.shape
    assert apply_denoising(img, {"method": "median", "kernelSize": 3}).shape == img.shape


def test_edge_detection_and_otsu():
    img = _sample_image()
    edges = apply_edge_detection(img, {"method": "canny", "lowThreshold": 30, "highThreshold": 90})
    assert edges.shape == img.shape
    seg = apply_segmentation(img, {"method": "otsu"})
    assert set(np.unique(seg)).issubset({0, 255})
