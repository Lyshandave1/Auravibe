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
import { toast } from "sonner";

export function FeedbackModal() {
  const { feedbackOpen, setFeedbackOpen } = useUI();
  const [text, setText] = useState("");
  const close = () => {
    setFeedbackOpen(false);
    setText("");
  };
  const submit = () => {
    if (!text.trim()) return;
    toast.success("Thanks for your feedback!", {
      description: "We appreciate you helping us improve.",
    });
    close();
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
          placeholder="Your feedback..."
          rows={5}
          data-testid="feedback-text"
        />
        <DialogFooter>
          <Button variant="ghost" onClick={close} className="cursor-pointer">
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!text.trim()}
            className="bg-primary hover:bg-primary/90 rounded-full cursor-pointer"
            data-testid="feedback-submit"
          >
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default FeedbackModal;
