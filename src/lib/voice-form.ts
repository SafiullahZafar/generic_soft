import { z } from "zod";

/** Text shown and spoken to the user, in both languages of the assistant. */
export type Words = { en: string; ur: string };
const words = z.object({ en: z.string(), ur: z.string() });

const fieldSchema = z.object({
  key: z.string(),
  label: words,
  /** A text field with options suggests them, but also takes a new name. */
  type: z.enum(["text", "number", "select", "date"]),
  options: z.array(z.object({ value: z.string(), label: z.string() })).default([]),
  required: z.boolean().default(false),
});
export type VoiceFormField = z.infer<typeof fieldSchema>;

/** What a voice command is about to do, ready to be checked and corrected on screen. */
export const voiceFormSchema = z.object({
  title: words,
  button: words.optional(),
  hint: words.optional(),
  danger: z.boolean().default(false),
  fields: z.array(fieldSchema).default([]),
  columns: z.array(fieldSchema).default([]),
  values: z.object({
    fields: z.record(z.string(), z.string()),
    rows: z.array(z.record(z.string(), z.string())),
  }),
});
export type VoiceForm = z.infer<typeof voiceFormSchema>;
export type VoiceFormInput = z.input<typeof voiceFormSchema>;
export type VoiceFormValues = VoiceForm["values"];

export const voiceFormValuesSchema = z.object({
  fields: z.record(z.string().max(30), z.string().trim().max(500)),
  rows: z.array(z.record(z.string().max(30), z.string().trim().max(200))).max(60),
});

/** The answer to a question about the shop. */
export type VoiceAnswer = { title: Words; spoken: Words; rows: { label: Words; value: string }[] };
