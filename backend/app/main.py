"""
Digital Image Enhancement System (DIES) — Python FastAPI Service.
Provides OpenCV / NumPy / scikit-image REST endpoints mirroring /api/v1/*.
"""
from __future__ import annotations

import os
from typing import Any, Dict

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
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


def verify_bearer_token(authorization: str = Header(default="")) -> Dict[str, Any]:
    """
    Verify a Firebase ID token with firebase-admin. Fails closed: if the
    Admin SDK / credentials are not configured, every protected endpoint
    returns 503 instead of silently accepting unauthenticated requests.
    (This FastAPI service is not the production backend; production is the
    Node service in server.ts. Do not deploy this without credentials.)
    """
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required.")
    try:
        import firebase_admin
        from firebase_admin import auth as firebase_auth

        if not firebase_admin._apps:
            firebase_admin.initialize_app()
        decoded = firebase_auth.verify_id_token(authorization[7:].strip())
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=503, detail="Authentication is not configured on this service.")
    if not decoded.get("email_verified"):
        raise HTTPException(status_code=403, detail="Please verify your email address.")
    return {"uid": decoded["uid"], "email": decoded.get("email")}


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
