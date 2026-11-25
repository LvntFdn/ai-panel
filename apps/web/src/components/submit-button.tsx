"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

/** Sunucu aksiyonlu formlarda gönderim sırasında devre dışı kalan düğme. */
export function SubmitButton({ children, pendingText, ...props }: React.ComponentProps<typeof Button> & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...props} disabled={pending || props.disabled}>
      {pending ? (pendingText ?? "Kaydediliyor…") : children}
    </Button>
  );
}

/** Onay isteyen gönderim düğmesi (silme vb.). */
export function ConfirmSubmit({ children, message, ...props }: React.ComponentProps<typeof Button> & { message: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      {...props}
      disabled={pending || props.disabled}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {children}
    </Button>
  );
}
