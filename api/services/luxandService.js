const axios = require("axios");
const FormData = require("form-data");
const logger = require("../utils/logger");

/**
 * Luxand.cloud face verification — compare two face images.
 * Docs: https://luxand.cloud — set LUXAND_API_TOKEN from dashboard.
 * Default endpoint compares two photos (multipart: photo, photo2).
 */
class LuxandService {
  constructor() {
    this.token = process.env.LUXAND_API_TOKEN || "";
    this.verifyUrl =
      process.env.LUXAND_VERIFY_URL || "https://api.luxand.cloud/photo/verify";
    this.minScore = Number(process.env.LUXAND_MIN_SIMILARITY_PERCENT || 70);
  }

  /**
   * @returns {{ ok: boolean, similarityPercent: number|null, raw?: any, error?: string, mock?: boolean }}
   */
  async compareFaceImages(bufferA, bufferB, filenameA = "reference.jpg", filenameB = "selfie.jpg") {
    if (process.env.LUXAND_MOCK_SUCCESS === "true") {
      logger.warn("Luxand: LUXAND_MOCK_SUCCESS=true — returning passing score");
      return { ok: true, similarityPercent: 99, mock: true };
    }

    if (!this.token) {
      logger.warn("Luxand: LUXAND_API_TOKEN not set");
      return {
        ok: false,
        similarityPercent: null,
        error: "Face verification is not configured (LUXAND_API_TOKEN). Set it on the server."
      };
    }

    try {
      const form = new FormData();
      form.append("photo", bufferA, { filename: filenameA });
      form.append("photo2", bufferB, { filename: filenameB });

      const { data, status } = await axios.post(this.verifyUrl, form, {
        headers: {
          token: this.token,
          ...form.getHeaders()
        },
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        validateStatus: () => true
      });

      if (status < 200 || status >= 300) {
        logger.error("Luxand HTTP error:", status, data);
        return {
          ok: false,
          similarityPercent: null,
          error: (data && (data.message || data.error || data.msg)) || `Luxand request failed (${status})`,
          raw: data
        };
      }

      const similarityPercent = this.normalizeScore(data);
      if (similarityPercent == null) {
        logger.warn("Luxand: unexpected response shape", data);
        return {
          ok: false,
          similarityPercent: null,
          error: "Could not read similarity score from Luxand response",
          raw: data
        };
      }

      const ok = similarityPercent >= this.minScore;
      return {
        ok,
        similarityPercent,
        raw: data,
        ...(ok ? {} : { error: `Face match ${similarityPercent.toFixed(1)}% is below required ${this.minScore}%` })
      };
    } catch (err) {
      logger.error("Luxand error:", err.message);
      return {
        ok: false,
        similarityPercent: null,
        error: err.response?.data?.message || err.message || "Luxand request error"
      };
    }
  }

  normalizeScore(data) {
    if (!data || typeof data !== "object") return null;
    const tryNum = (v) => {
      if (v == null || Number.isNaN(Number(v))) return null;
      let n = Number(v);
      if (n <= 1 && n >= 0) n *= 100;
      return n;
    };

    let s =
      tryNum(data.similarity) ??
      tryNum(data.Similarity) ??
      tryNum(data.match) ??
      tryNum(data.probability) ??
      tryNum(data.score);

    if (s != null) return Math.min(100, Math.max(0, s));

    if (data.result && typeof data.result === "object") {
      return this.normalizeScore(data.result);
    }

    return null;
  }
}

module.exports = new LuxandService();
