import { api } from "./api";

// One token per submission attempt: if the network drops after the server saved
// the request, retrying with the same token returns the SAME reference ID
// instead of creating a duplicate.
export const newClientToken = () =>
  (window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 64);

const MAX_BYTES = 5 * 1024 * 1024;
const OK_TYPES = ["image/png", "image/jpeg", "image/webp"];

export const validateImageFile = (file) => {
  if (!file) return "No file selected.";
  if (!OK_TYPES.includes(file.type)) return "Please choose a PNG, JPG or WEBP image.";
  if (file.size > MAX_BYTES) return "Image is too large (max 5 MB).";
  return "";
};

/** Upload a customer file (Blob/File). Returns upload_id, or throws with a readable message. */
export const uploadCustomerFile = async (blob, kind, filename = "upload.png") => {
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
