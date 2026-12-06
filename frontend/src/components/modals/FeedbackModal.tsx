import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { api } from "@/lib/api";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export function FeedbackModal() {
  const { feedbackOpen, setFeedbackOpen } = useUI();
  const [text, setText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const close = () => {
    if (isSubmitting) return;
    setFeedbackOpen(false);
    setText("");
  };

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    setIsSubmitting(true);
    try {
      await api.post("/feedback", { message: trimmed });
      toast.success("Feedback received!", {
        description: "Thank you for helping us make Auravibe better.",
      });
      close();
    } catch (err: any) {
      console.error("Feedback submission error:", err);
      toast.error(err?.response?.data?.detail || "Failed to submit feedback. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={feedbackOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent className="bg-card border-border sm:max-w-md" data-testid="feedback-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Send Feedback</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground -mt-2">
          Tell us what you love or what we can improve.
        </p>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Share your thoughts, suggestions, or bug reports..."
          rows={5}
          disabled={isSubmitting}
          data-testid="feedback-text"
        />
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={close} disabled={isSubmitting} className="cursor-pointer">
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!text.trim() || isSubmitting}
            className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-full cursor-pointer min-w-20"
            data-testid="feedback-submit"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={15} className="animate-spin mr-1.5" />
                Sending...
              </>
            ) : (
              "Send"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default FeedbackModal;
