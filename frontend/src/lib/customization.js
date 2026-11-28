import { api } from "./api";

// One token per submission attempt: if the network drops after the server saved
// the request, retrying with the same token returns the SAME reference ID
// instead of creating a duplicate.
export const newClientToken = () =>
  (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 64);

const MAX_BYTES = 5 * 1024 * 1024;
const OK_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const validateImageFile = (file, { allowSvg = false } = {}) => {
  if (!file) return "No file selected.";
  const svg = allowSvg && (file.type === "image/svg+xml" || /\.svg$/i.test(file.name || ""));
  if (!OK_TYPES.includes(file.type) && !svg) return allowSvg ? "Please choose a PNG, JPG, WEBP or SVG file." : "Please choose a PNG, JPG or WEBP image.";
  if (file.size > MAX_BYTES) return "Image is too large (max 5 MB).";
  return "";
};

const SVG_BLOCKED = /<\s*script|<\s*foreignobject|<\s*iframe|<\s*embed|<\s*object|<!entity|<!doctype|javascript:|data:text\/html|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i;

/**
 * Read a customer logo. SVGs are checked (no scripts / external links), given a size if they lack one,
 * and rasterised so every preview path works the same. Returns { img, png, original, isSvg } or { error }.
 */
export const readLogoFile = async (file) => {
  const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name || "");
  if (!isSvg) {
    const img = await loadImage(URL.createObjectURL(file));
    return img ? { img, png: file, original: null, isSvg: false } : { error: "Could not read this image." };
  }
  const text = await file.text();
  if (SVG_BLOCKED.test(text)) return { error: "This SVG contains scripts or external links. Please export a plain SVG or a PNG." };
  let doc;
  try { doc = new DOMParser().parseFromString(text, "image/svg+xml"); } catch { doc = null; }
  const svg = doc?.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg" || doc.getElementsByTagName("parsererror").length) return { error: "This SVG file could not be read." };
  const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
  let w = parseFloat(svg.getAttribute("width")) || vb[2] || 1000, h = parseFloat(svg.getAttribute("height")) || vb[3] || 1000;
  const k = 1400 / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k);
  svg.setAttribute("width", w); svg.setAttribute("height", h);
  if (!svg.getAttribute("viewBox") && vb.length < 4) svg.setAttribute("viewBox", `0 0 ${w / k} ${h / k}`);
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
  const url = URL.createObjectURL(blob);
  const im = await loadImage(url);
  if (!im) return { error: "This SVG file could not be displayed." };
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(im, 0, 0, w, h);
  URL.revokeObjectURL(url);
  const png = await canvasToBlob(c, "image/png");
  return { img: c, png, original: file, isSvg: true };
};

/** Upload a customer file (Blob/File). Returns upload_id, or throws with a readable message. */
export const uploadCustomerFile = async (blob, kind, filename) => {
  filename = filename || `${kind}.${({ "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" })[blob?.type] || "png"}`;
  const fd = new FormData();
  fd.append("file", blob, filename);
  fd.append("kind", kind);
  try {
    const { data } = await api.post("/customization/upload", fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data.upload_id;
  } catch (e) {
    throw new Error(e?.response?.data?.detail || "File upload failed.");
  }
};

export const errorMessage = (e, fallback = "Something went wrong. Please try again.") => {
  const d = e?.response?.data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d[0]?.msg) return d[0].msg.replace(/^Value error, /, "");
  if (e?.response?.status === 429) return "Too many requests. Please wait a little and try again.";
  if (!e?.response) return "Network error — please check your connection and try again.";
  return fallback;
};

// Cached AI feature flags — fetched only when a tool is opened, never on page load.
let configPromise = null;
export const getAIConfig = () => {
  if (!configPromise) {
    configPromise = api
      .get("/ai/config")
      .then((r) => r.data)
      .catch(() => {
        configPromise = null;
        return { features: {}, gemini_active: false, unavailable: true };
      });
  }
  return configPromise;
};

/** Draw an image URL/file onto a canvas-friendly <img>. Resolves null if it can't load. */
export const loadImage = (src) =>
  new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** canvas.toBlob as a promise; resolves null if the canvas is tainted. */
export const canvasToBlob = (canvas, type = "image/png", quality) =>
  new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), type, quality);
    } catch {
      resolve(null);
    }
  });
