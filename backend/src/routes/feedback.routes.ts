import { Router, Response } from "express";
import { optionalAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { db } from "../db/index.js";
import { feedbacks } from "../db/schema.js";
import { v4 as uuidv4 } from "uuid";

const router = Router();

// Submit user feedback
router.post("/feedback", optionalAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { message, category } = req.body || {};

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ detail: "Feedback message cannot be empty." });
    }

    const trimmedMessage = message.trim();
    if (trimmedMessage.length > 3000) {
      return res.status(400).json({ detail: "Feedback is too long (maximum 3000 characters)." });
    }

    const id = `fb_${uuidv4()}`;
    const user = req.user;

    const [saved] = await db
      .insert(feedbacks)
      .values({
        id,
        userId: user?.userId || null,
        userEmail: user?.email || null,
        userName: user?.name || null,
        category: typeof category === "string" && category.trim() ? category.trim() : "general",
        message: trimmedMessage,
        createdAt: new Date(),
      })
      .returning();

    return res.status(201).json({
      success: true,
      message: "Feedback submitted successfully",
      feedback: saved,
    });
  } catch (error: any) {
    console.error("Feedback submission error:", error);
    return res.status(500).json({ detail: "Failed to submit feedback. Please try again later." });
  }
});

export default router;

