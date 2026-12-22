"""Core OpenCV / NumPy / scikit-image Digital Image Processing algorithms."""
from __future__ import annotations

import base64
import json
from typing import Any, Dict

import cv2
import numpy as np
from fastapi import HTTPException, UploadFile
from skimage.metrics import peak_signal_noise_ratio, structural_similarity

MAX_BYTES = 12 * 1024 * 1024


def parse_json_params(raw: str) -> Dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


async def decode_upload(upload: UploadFile) -> np.ndarray:
    data = await upload.read()
    if not data or len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="Invalid file size (must be 1B–12MB).")
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Corrupted or unsupported image format.")
    return img


def compute_metrics(orig: np.ndarray, proc: np.ndarray) -> Dict[str, Any]:
    if orig.shape != proc.shape:
        return {"sameDimensions": False, "mse": 0.0, "psnr": None, "ssim": 0.0, "isIdentical": False}
    mse = float(np.mean((orig.astype(np.float64) - proc.astype(np.float64)) ** 2))
    is_identical = mse < 1e-6
    psnr = None if is_identical else round(float(peak_signal_noise_ratio(orig, proc, data_range=255)), 2)
    g1 = cv2.cvtColor(orig, cv2.COLOR_BGR2GRAY)
    g2 = cv2.cvtColor(proc, cv2.COLOR_BGR2GRAY)
    ssim = round(float(structural_similarity(g1, g2, data_range=255)), 4)
    return {
        "sameDimensions": True,
        "mse": round(mse, 3),
        "psnr": psnr,
        "ssim": ssim,
        "isIdentical": is_identical,
    }


def apply_enhancement(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    brightness = float(cfg.get("brightness", 0))
    contrast = float(cfg.get("contrast", 0))
    gamma = max(0.2, min(3.0, float(cfg.get("gamma", 1.0))))
    exposure = float(cfg.get("exposure", 0))
    saturation = float(cfg.get("saturation", 0))
    sharpness = float(cfg.get("sharpness", 0))

    work = img.astype(np.float32) * (2.0 ** exposure) + brightness * 1.28
    alpha = 1.0 + contrast / 100.0
    work = alpha * (work - 128.0) + 128.0
    work = np.clip(work, 0, 255).astype(np.uint8)

    lut = np.array([np.clip(((i / 255.0) ** (1.0 / gamma)) * 255.0, 0, 255) for i in range(256)], dtype=np.uint8)
    work = cv2.LUT(work, lut)

    if saturation != 0:
        hsv = cv2.cvtColor(work, cv2.COLOR_BGR2HSV).astype(np.float32)
        hsv[:, :, 1] = np.clip(hsv[:, :, 1] * (1.0 + saturation / 100.0), 0, 255)
        work = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)

    if sharpness > 0:
        blur = cv2.GaussianBlur(work, (0, 0), 1.2)
        amount = (sharpness / 100.0) * 1.6
        work = cv2.addWeighted(work, 1.0 + amount, blur, -amount, 0)

    return work


def apply_histogram(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    method = cfg.get("method", "clahe")
    ycrcb = cv2.cvtColor(img, cv2.COLOR_BGR2YCrCb)
    y = ycrcb[:, :, 0]
    if method == "equalization":
        ycrcb[:, :, 0] = cv2.equalizeHist(y)
    elif method == "contrast-stretch":
        low_p = float(cfg.get("lowPct", 2))
        high_p = float(cfg.get("highPct", 98))
        lo, hi = np.percentile(y, [low_p, high_p])
        ycrcb[:, :, 0] = np.clip((y.astype(np.float32) - lo) / max(hi - lo, 1.0) * 255.0, 0, 255).astype(np.uint8)
    else:
        clip = float(cfg.get("clipLimit", 2.2)) if method == "clahe" else 40.0
        tiles = max(2, min(16, int(cfg.get("tileGridSize", 8))))
        clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=(tiles, tiles))
        ycrcb[:, :, 0] = clahe.apply(y)
    return cv2.cvtColor(ycrcb, cv2.COLOR_YCrCb2BGR)


def apply_denoising(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    method = cfg.get("method", "bilateral")
    k = max(3, int(cfg.get("kernelSize", 5)) | 1)
    if method == "gaussian":
        return cv2.GaussianBlur(img, (k, k), float(cfg.get("sigma", 1.4)))
    if method == "median":
        return cv2.medianBlur(img, min(k, 9))
    if method == "nlm":
        h = float(cfg.get("h", 12))
        win = max(5, int(cfg.get("windowSize", 21)) | 1)
        return cv2.fastNlMeansDenoisingColored(img, None, h, h, 7, win)
    return cv2.bilateralFilter(img, k, float(cfg.get("sigmaColor", 35)), float(cfg.get("sigmaSpace", 5)))


def apply_sharpening(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    method = cfg.get("method", "unsharp-mask")
    strength = float(cfg.get("strength", 1.2))
    sigma = float(cfg.get("sigma", 1.2))
    if method == "laplacian":
        lap = cv2.Laplacian(img, cv2.CV_32F, ksize=3)
        return np.clip(img.astype(np.float32) - strength * 0.4 * lap, 0, 255).astype(np.uint8)
    blur = cv2.GaussianBlur(img, (0, 0), sigma)
    return cv2.addWeighted(img, 1.0 + strength, blur, -strength, 0)


def apply_edge_detection(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    method = cfg.get("method", "canny")
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    if method == "sobel":
        gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
        edges = np.clip(cv2.magnitude(gx, gy), 0, 255).astype(np.uint8)
        _, edges = cv2.threshold(edges, float(cfg.get("threshold", 45)), 255, cv2.THRESH_TOZERO)
    elif method == "prewitt":
        kx = np.array([[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]], dtype=np.float32)
        ky = kx.T
        gx = cv2.filter2D(gray.astype(np.float32), -1, kx)
        gy = cv2.filter2D(gray.astype(np.float32), -1, ky)
        edges = np.clip(cv2.magnitude(gx, gy), 0, 255).astype(np.uint8)
    elif method == "roberts":
        kx = np.array([[1, 0], [0, -1]], dtype=np.float32)
        ky = np.array([[0, 1], [-1, 0]], dtype=np.float32)
        gx = cv2.filter2D(gray.astype(np.float32), -1, kx)
        gy = cv2.filter2D(gray.astype(np.float32), -1, ky)
        edges = np.clip(cv2.magnitude(gx, gy), 0, 255).astype(np.uint8)
    else:
        low_t = float(cfg.get("lowThreshold", 40))
        high_t = float(cfg.get("highThreshold", 110))
        sigma = float(cfg.get("sigma", 1.2))
        blurred = cv2.GaussianBlur(gray, (5, 5), sigma)
        edges = cv2.Canny(blurred, low_t, high_t)
    return cv2.cvtColor(edges, cv2.COLOR_GRAY2BGR)


def apply_segmentation(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    method = cfg.get("method", "otsu")
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    t = float(cfg.get("threshold", 127))
    if method == "binary":
        _, mask = cv2.threshold(gray, t, 255, cv2.THRESH_BINARY)
    elif method == "binary-inv":
        _, mask = cv2.threshold(gray, t, 255, cv2.THRESH_BINARY_INV)
    elif method == "adaptive":
        bs = max(3, int(cfg.get("blockSize", 15)) | 1)
        c = float(cfg.get("constantC", 6))
        mask = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY, bs, c)
    else:
        _, mask = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        k = max(3, int(cfg.get("kernelSize", 3)) | 1)
        kernel = np.ones((k, k), np.uint8)
        iters = max(1, min(4, int(cfg.get("iterations", 1))))
        if method == "erosion":
            mask = cv2.erode(mask, kernel, iterations=iters)
        elif method == "dilation":
            mask = cv2.dilate(mask, kernel, iterations=iters)
        elif method == "opening":
            mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel, iterations=iters)
        elif method == "closing":
            mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel, iterations=iters)
    return cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR)


def apply_color_mode(img: np.ndarray, cfg: Dict[str, Any]) -> np.ndarray:
    mode = cfg.get("mode", "grayscale")
    if mode == "grayscale":
        g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        return cv2.cvtColor(g, cv2.COLOR_GRAY2BGR)
    b, g, r = cv2.split(img)
    z = np.zeros_like(b)
    if mode == "red":
        return cv2.merge([z, z, r])
    if mode == "green":
        return cv2.merge([z, g, z])
    if mode == "blue":
        return cv2.merge([b, z, z])
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    if mode in ("hue", "saturation", "value"):
        idx = {"hue": 0, "saturation": 1, "value": 2}[mode]
        return cv2.cvtColor(hsv[:, :, idx], cv2.COLOR_GRAY2BGR)
    return img


def encode_response(orig: np.ndarray, proc: np.ndarray, fmt: str, quality: int, meta: Dict[str, Any]) -> Dict[str, Any]:
    fmt = fmt.lower()
    if fmt == "jpeg" or fmt == "jpg":
        ok, buf = cv2.imencode(".jpg", proc, [cv2.IMWRITE_JPEG_QUALITY, max(50, min(100, quality))])
        mime, out_fmt = "image/jpeg", "jpeg"
    elif fmt == "webp":
        ok, buf = cv2.imencode(".webp", proc, [cv2.IMWRITE_WEBP_QUALITY, max(50, min(100, quality))])
        mime, out_fmt = "image/webp", "webp"
    else:
        ok, buf = cv2.imencode(".png", proc)
        mime, out_fmt = "image/png", "png"
    if not ok:
        raise HTTPException(status_code=500, detail="Encoding failed.")
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    h, w = proc.shape[:2]
    return {
        "imageDataUrl": f"data:{mime};base64,{b64}",
        "outputInfo": {"width": w, "height": h, "format": out_fmt, "sizeBytes": len(buf)},
        "metrics": compute_metrics(orig, proc),
        "metadata": meta,
    }
