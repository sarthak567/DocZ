const crypto = require("crypto");
const Document = require("../models/Document");
const luxandService = require("../services/luxandService");
const logger = require("../utils/logger");

exports.reclaimOwnership = async (req, res) => {
  try {
    const { selfieData, idDocumentData, selfieFileName, idFileName } = req.body;
    const wallet = req.user.walletAddress.toLowerCase();

    if (!selfieData || !idDocumentData) {
      return res.status(400).json({
        error:
          "selfie and the same ID document file are required. We use the file hash to find your record—no document ID needed."
      });
    }

    const referenceBuffer = Buffer.from(idDocumentData, "base64");
    const fileHash = crypto.createHash("sha256").update(referenceBuffer).digest("hex");
    const doc = await Document.findOne({ documentHash: fileHash }).sort({ createdAt: -1 });
    if (!doc) {
      return res.status(404).json({
        error: "No registration found for this file. Upload the exact same file that was stored in DocZ+."
      });
    }

    if (doc.owner.toLowerCase() === wallet) {
      return res.status(400).json({ error: "You are already listed as the owner of this document" });
    }

    const refName = idFileName || doc.filename || "id-document.jpg";
    const selfieBuffer = Buffer.from(selfieData, "base64");
    const selfieName = selfieFileName || "selfie.jpg";

    const lux = await luxandService.compareFaceImages(referenceBuffer, selfieBuffer, refName, selfieName);
    if (!lux.ok) {
      const status = lux.similarityPercent != null ? 403 : 503;
      return res.status(status).json({
        error: lux.error || "Face verification failed",
        similarityPercent: lux.similarityPercent,
        mock: lux.mock || undefined
      });
    }

    const previousOwner = doc.owner;
    doc.owner = wallet;
    doc.auditLog.push({
      action: "ownership_reclaimed",
      performedBy: wallet,
      timestamp: new Date(),
      details: `Ownership transferred from ${previousOwner} via face match (${Number(lux.similarityPercent).toFixed(1)}%). On-chain owner may still differ until the contract supports transfer.`
    });
    await doc.save();

    return res.status(200).json({
      success: true,
      message:
        "Ownership updated for your wallet in DocZ+. The on-chain record for this document may still list the previous wallet until you add a contract transfer.",
      documentId: doc._id,
      newOwner: wallet,
      previousOwner,
      similarityPercent: lux.similarityPercent,
      onChainNote: "MongoDB owner updated; smart contract not modified in this version."
    });
  } catch (e) {
    logger.error("Reclaim error:", e);
    return res.status(500).json({ error: e.message || "Reclaim failed" });
  }
};
