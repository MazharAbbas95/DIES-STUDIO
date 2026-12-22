"""
Digital Image Enhancement System (DIES) — Python FastAPI Service.
Provides OpenCV / NumPy / scikit-image REST endpoints mirroring /api/v1/*.
"""
from __future__ import annotations

import os
from typing import Any, Dict

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.services.dip_service import (
    apply_color_mode,
    apply_denoising,
    apply_edge_detection,
    apply_enhancement,
    apply_histogram,
    apply_segmentation,
    apply_sharpening,
    compute_metrics,
    decode_upload,
    encode_response,
    parse_json_params,
)

app = FastAPI(
    title="Digital Image Enhancement System (DIES) API",
    version="1.0.0",
    description="OpenCV, NumPy, and scikit-image REST API for real Digital Image Processing.",
)

origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


def verify_bearer_token() -> Dict[str, Any]:
    """
    Placeholder dependency for Firebase Admin ID token verification.
    Configure FIREBASE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS in production
    and verify Authorization: Bearer <idToken> via firebase_admin.auth.verify_id_token().
    """
    return {"uid": "configured-via-firebase-admin"}


@app.get("/api/v1/health")
def health_check() -> Dict[str, str]:
    return {"status": "ok", "service": "dies-fastapi-opencv"}


@app.post("/api/v1/enhancement/apply")
async def enhancement_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_enhancement(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/histogram/apply")
async def histogram_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_histogram(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/denoising/apply")
async def denoising_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_denoising(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/sharpening/apply")
async def sharpening_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_sharpening(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/edge-detection/apply")
async def edge_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_edge_detection(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/segmentation/apply")
async def segmentation_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_segmentation(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/color/apply")
async def color_endpoint(
    image: UploadFile = File(...),
    params: str = Form("{}"),
    outputFormat: str = Form("png"),
    jpegQuality: int = Form(92),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    orig = await decode_upload(image)
    cfg = parse_json_params(params)
    out = apply_color_mode(orig, cfg)
    return encode_response(orig, out, outputFormat, jpegQuality, cfg)


@app.post("/api/v1/analysis/metrics")
async def metrics_endpoint(
    reference: UploadFile = File(...),
    target: UploadFile = File(...),
    _user: Dict[str, Any] = Depends(verify_bearer_token),
):
    ref = await decode_upload(reference)
    tgt = await decode_upload(target)
    if ref.shape != tgt.shape:
        raise HTTPException(status_code=400, detail="Images must share identical dimensions.")
    return {"metrics": compute_metrics(ref, tgt)}
