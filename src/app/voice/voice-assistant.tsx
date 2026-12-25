"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff, RotateCcw, Send, X } from "lucide-react";
import type { ApiOrder } from "../pos-app";
import type { PageName } from "@/lib/access";
import type { VoiceAnswer, VoiceForm, VoiceFormValues } from "@/lib/voice-form";
import { createSilenceDetector, MAX_RECORDING_MS } from "./silence-detector";
import { isFormComplete, VoiceFormEditor } from "./voice-form";

export type VoiceLanguage = "en" | "ur";
type CandidateProduct = { id: number; name: string; price: string; unit: "KG" | "PIECE" | "LITER"; score: number };
type DraftItem = {
  name: string;
  quantity: string;
  inputUnit: string;
  price: string | null;
  resolvedProductId: number | null;
  candidateProductIds: number[];
  candidateProducts: CandidateProduct[];
  needsProductChoice: boolean;
  needsUnitChoice: boolean;
  needsPriceChoice: boolean;
};
type CustomerCandidate = { id: string; name: string; score: number };
type ProductDraft = { name: string; category: string; price: string; costPrice: string; stock: string; unit: "KG" | "PIECE" | "LITER" };
type VoiceFields = {
  product?: (ProductDraft & { categories: string[] }) | null;
  amount?: string | null;
  customer?: string | null;
  customerId?: string | null;
  customerCandidates?: CustomerCandidate[];
  items?: DraftItem[];
  note?: string | null;
  date?: string | null;
  category?: { id: number | null; name: string | null; ambiguous: boolean } | null;
  categoryCandidates?: { id: number; name: string }[];
  balance?: string;
  balanceLabel?: string;
  sales?: string;
  orders?: number;
  expenses?: string;
  stock?: { name: string; stock: string; unit: string }[];
  order?: ApiOrder;
  discount?: string | null;
  phone?: string | null;
  form?: VoiceForm;
  answer?: VoiceAnswer;
  page?: PageName;
};
/** What is finished and what is left of a command such as "sell 3 cola, add 5 and print the bill". */
type CommandRun = { messages: string[]; draftIds: string[]; saved: number; order: ApiOrder | null; page: PageName | null; rest: unknown[] };
const emptyRun = (rest: unknown[] = []): CommandRun => ({ messages: [], draftIds: [], saved: 0, order: null, page: null, rest });
const CARRIED_UNDO = "pos-voice-undo";
type SavedReply = { message?: { en: string; ur: string }; canUndo?: boolean };
type VoiceReply = {
  draftId: string | null;
  action: string;
  fields: VoiceFields;
  confirm_text: string;
  needs_review: boolean;
  ambiguities: { customer?: CustomerCandidate[]; items?: DraftItem[] };
  transcript?: string;
  readOnly?: boolean;
  nextSteps?: unknown[];
};
type Usage = Record<"voice" | "text", { limit: number | null; left: number | null; nextAt: string | null }>;
type EditableItem = { productId: string; quantity: string; unit: string; unitPrice: string };

const translations = {
  en: {
    voice: "Voice",
    recording: "Recording",
    tapStop: "I will answer when you stop speaking. Tap the mic to finish now.",
    productName: "Product name",
    productCategory: "Category",
    costPrice: "Cost price",
    stock: "Opening stock",
    spokenSaved: "Saved.",
    typeInstead: "Type instead",
    send: "Understand",
    save: "Save record",
    cancel: "Cancel",
    review: "I reviewed the highlighted fields",
    amount: "Amount",
    customer: "Customer",
    note: "Note",
    date: "Date",
    category: "Expense category",
    discount: "Discount",
    opening: "Opening",
    noAccess: "Your account does not have access to this page:",
    product: "Product",
    quantity: "Quantity",
    unit: "Unit",
    price: "Unit price",
    useCatalog: "Use catalog price",
    useSpoken: "Use spoken price",
    createCustomer: "Create a new customer",
    name: "Customer name",
    speak: "Speak replies",
    autoSave: "Save clear commands without asking",
    emptyStock: "No stock-tracked products yet.",
    autoIntro: "Say or type it, for example “add 10 chips in stock”. Clear commands are saved at once and can be undone for 2 minutes. If something is unclear, you will be asked first.",
    working: "Working…",
    leftThisHour: "Left this hour –",
    voiceCommands: "voice",
    textCommands: "typed",
    nextAt: "next at",
    done: "Done",
    stepsLeft: "Steps left after this one",
    stepsSkipped: "The remaining steps were not done.",
    tasksDone: "tasks done.",
    printing: "Printing the receipt.",
    undone: "Voice record undone.",
    partlyUndone: "Some of it could not be undone:",
    newPrice: "New price",
    language: "Language",
    undo: "Undo",
    undoConfirm: "Undo this voice record? Stock and ledger changes will be reversed.",
    confirmUndo: "Confirm undo",
    permission: "Microphone permission denied. You can type instead.",
    unsupported: "Microphone recording is not supported in this browser. You can type instead.",
    noSpeech: "No clear speech was heard. Please try again or type instead.",
    disabled: "Voice is not enabled on this server yet.",
    tryAgain: "Please try again.",
    speechFallback: "Your browser has no matching language voice; using its default voice.",
    speechUnavailable: "Speech output is unavailable in this browser.",
    reviewTitle: "Review before saving",
    summary: "Review the recognized request. Nothing is saved until you confirm.",
    readOnly: "Read-only result",
    candidates: "Choose the matching customer",
    confirmLabel: "Confirm voice record",
  },
  ur: {
    voice: "آواز",
    recording: "ریکارڈنگ جاری ہے",
    tapStop: "آپ کے خاموش ہوتے ہی جواب ملے گا۔ ابھی ختم کرنے کے لیے مائیک دبائیں۔",
    productName: "پروڈکٹ کا نام",
    productCategory: "قسم",
    costPrice: "قیمت خرید",
    stock: "ابتدائی اسٹاک",
    spokenSaved: "محفوظ ہو گیا۔",
    typeInstead: "متن لکھیں",
    send: "سمجھیں",
    save: "ریکارڈ محفوظ کریں",
    cancel: "منسوخ",
    review: "میں نے نمایاں معلومات چیک کر لی ہیں",
    amount: "رقم",
    customer: "گاہک",
    note: "تفصیل",
    date: "تاریخ",
    category: "خرچ کی قسم",
    discount: "رعایت",
    opening: "کھل رہا ہے:",
    noAccess: "آپ کو اس صفحے کی اجازت نہیں ہے:",
    product: "مصنوعہ",
    quantity: "مقدار",
    unit: "اکائی",
    price: "فی اکائی قیمت",
    useCatalog: "فہرست کی قیمت",
    useSpoken: "بولی گئی قیمت",
    createCustomer: "نیا گاہک بنائیں",
    name: "گاہک کا نام",
    speak: "جواب آواز میں سنائیں",
    autoSave: "واضح حکم بغیر پوچھے محفوظ کریں",
    emptyStock: "ابھی کوئی اسٹاک والی پروڈکٹ نہیں۔",
    autoIntro: "بولیں یا لکھیں، مثلاً ”چپس کا اسٹاک دس بڑھا دو“۔ واضح حکم فوراً محفوظ ہو جاتا ہے اور دو منٹ تک واپس ہو سکتا ہے۔ کچھ واضح نہ ہو تو پہلے پوچھا جائے گا۔",
    working: "کام ہو رہا ہے…",
    leftThisHour: "اس گھنٹے میں باقی –",
    voiceCommands: "آواز",
    textCommands: "لکھے ہوئے",
    nextAt: "اگلا",
    done: "ہو گیا",
    stepsLeft: "اس کے بعد باقی کام",
    stepsSkipped: "باقی کام نہیں کیے گئے۔",
    tasksDone: "کام ہو گئے۔",
    printing: "رسید پرنٹ ہو رہی ہے۔",
    undone: "ریکارڈ واپس کر دیا گیا۔",
    partlyUndone: "کچھ ریکارڈ واپس نہیں ہو سکا:",
    newPrice: "نئی قیمت",
    language: "زبان",
    undo: "واپس کریں",
    undoConfirm: "کیا یہ ریکارڈ واپس کرنا ہے؟ اسٹاک اور کھاتے کی تبدیلیاں واپس ہوں گی۔",
    confirmUndo: "واپس کرنے کی تصدیق",
    permission: "مائیکروفون کی اجازت نہیں ملی۔ آپ متن لکھ سکتے ہیں۔",
    unsupported: "اس براؤزر میں ریکارڈنگ دستیاب نہیں۔ آپ متن لکھ سکتے ہیں۔",
    noSpeech: "واضح آواز نہیں ملی۔ دوبارہ کوشش کریں یا متن لکھیں۔",
    disabled: "اس سرور پر آواز کی سہولت فعال نہیں ہے۔",
    tryAgain: "دوبارہ کوشش کریں۔",
    speechFallback: "اس زبان کی آواز دستیاب نہیں، براؤزر کی ڈیفالٹ آواز استعمال ہو رہی ہے۔",
    speechUnavailable: "اس براؤزر میں بول کر جواب دینا دستیاب نہیں۔",
    reviewTitle: "محفوظ کرنے سے پہلے دیکھیں",
    summary: "درخواست کی پہچانی گئی معلومات دیکھیں۔ تصدیق سے پہلے کچھ محفوظ نہیں ہوتا۔",
    readOnly: "صرف پڑھنے کا نتیجہ",
    candidates: "درست گاہک منتخب کریں",
    confirmLabel: "آواز کے ریکارڈ کی تصدیق",
  },
} as const;

/** Urdu wording for the server problems a shopkeeper meets most. */
const urduErrors: [RegExp, string][] = [
  [/product with that name/i, "اس نام کی پروڈکٹ پہلے سے موجود ہے۔"],
  [/customer with that name/i, "اس نام کا گاہک پہلے سے موجود ہے۔"],
  [/not enough stock/i, "اتنا اسٹاک موجود نہیں ہے۔"],
  [/your role/i, "آپ کو اس کام کی اجازت نہیں ہے۔"],
  [/too many|busy|took too long/i, "آواز کی سروس مصروف ہے۔ تھوڑی دیر بعد کوشش کریں۔"],
  [/out of date/i, "آواز کی سروس پرانی ہے۔ اسے دوبارہ چلائیں۔"],
  [/unavailable/i, "آواز کی سروس بند ہے یا جواب نہیں دے رہی۔"],
  [/no clear speech/i, "واضح آواز نہیں ملی۔ دوبارہ کوشش کریں یا متن لکھیں۔"],
  [/quantity/i, "مقدار درست نہیں ہے۔"],
  [/price|amount|total/i, "رقم درست نہیں ہے یا حد سے زیادہ ہے۔"],
  [/expired|no longer/i, "اس درخواست کا وقت ختم ہو گیا۔ دوبارہ بولیں۔"],
];

class RequestError extends Error {
  constructor(message: string, readonly status: number, readonly spoken: string | null) {
    super(message);
    this.name = `Http${status}`;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : `Request failed (${response.status}).`;
    const spoken = typeof body === "object" && body !== null && "spoken" in body && typeof body.spoken === "string"
      ? body.spoken
      : null;
    throw new RequestError(message, response.status, spoken);
  }
  return body as T;
}

function productChoice(product: ProductDraft) {
  return {
    name: product.name, category: product.category, price: product.price, stock: product.stock || "0", unit: product.unit,
    ...(product.costPrice.trim() ? { costPrice: product.costPrice } : {}),
  };
}

function todayInput() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export default function VoiceAssistant({
  language,
  onLanguageChange,
  speakReplies,
  onSpeakRepliesChange,
  autoSave,
  onAutoSaveChange,
  onRecordsChanged,
  onPrintOrder,
  canOpenPage,
  onOpenPage,
  kitchen,
}: {
  language: VoiceLanguage;
  onLanguageChange: (language: VoiceLanguage) => void;
  speakReplies: boolean;
  onSpeakRepliesChange: (enabled: boolean) => void;
  autoSave: boolean;
  onAutoSaveChange: (enabled: boolean) => void;
  onRecordsChanged: () => void;
  onPrintOrder: (order: ApiOrder, message: string) => void;
  canOpenPage: (page: PageName) => boolean;
  onOpenPage: (page: PageName) => void;
  kitchen: boolean;
}) {
  const [enabled, setEnabled] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [text, setText] = useState("");
  const [reply, setReply] = useState<VoiceReply | null>(null);
  const [amount, setAmount] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [createCustomer, setCreateCustomer] = useState(false);
  const [note, setNote] = useState("");
  const [discount, setDiscount] = useState("");
  const [product, setProduct] = useState<ProductDraft | null>(null);
  const [formValues, setFormValues] = useState<VoiceFormValues | null>(null);
  const [date, setDate] = useState(todayInput);
  const [categoryId, setCategoryId] = useState("");
  const [items, setItems] = useState<EditableItem[]>([]);
  const [resolvedItems, setResolvedItems] = useState<DraftItem[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [speechNotice, setSpeechNotice] = useState("");
  const [undoConfirm, setUndoConfirm] = useState(false);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [undoDraftIds, setUndoDraftIds] = useState<string[]>([]);
  const [progress, setProgress] = useState("");
  const runRef = useRef<CommandRun>(emptyRun());
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const discardRef = useRef(false);
  const playerRef = useRef<HTMLAudioElement | null>(null);
  const speechIdRef = useRef(0);
  const strings = translations[language];
  const direction = language === "ur" ? "rtl" : "ltr";

  useEffect(() => {
    if (busy) return;
    let active = true;
    requestJson<{ enabled: boolean; usage: Usage }>("/api/voice/status")
      .then((result) => { if (active) { setEnabled(result.enabled); setUsage(result.usage); } })
      .catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
    // Asked again after each command and on opening, so the number left is right.
  }, [busy, open]);

  function describeUsage() {
    const parts = (["voice", "text"] as const).flatMap((kind) => {
      const entry = usage?.[kind];
      if (!entry || entry.limit === null) return [];
      const time = entry.nextAt ? new Date(entry.nextAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
      const name = kind === "voice" ? strings.voiceCommands : strings.textCommands;
      return `${name}: ${entry.left}/${entry.limit}${time ? ` (${strings.nextAt} ${time})` : ""}`;
    });
    return parts.length ? `${strings.leftThisHour} ${parts.join(" · ")}` : "";
  }

  useEffect(() => {
    if (!undoDraftIds.length) return;
    const timeout = window.setTimeout(() => {
      setUndoAvailable(false);
      setUndoDraftIds([]);
    }, 120_000);
    return () => window.clearTimeout(timeout);
  }, [undoDraftIds]);

  useEffect(() => {
    // Every page has its own assistant; the undo of "save this and open that page" moves along.
    const carried = window.sessionStorage.getItem(CARRIED_UNDO);
    if (!carried) return;
    const timer = window.setTimeout(() => {
      window.sessionStorage.removeItem(CARRIED_UNDO);
      setUndoDraftIds(JSON.parse(carried) as string[]);
      setUndoAvailable(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const stopRecording = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const stopSpeaking = useCallback(() => {
    speechIdRef.current += 1;
    playerRef.current?.pause();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  useEffect(() => () => {
    discardRef.current = true;
    stopRecording();
    stopSpeaking();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, [stopRecording, stopSpeaking]);

  async function playServerSpeech(textToSpeak: string, speechId: number) {
    const response = await fetch("/api/voice/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: textToSpeak.slice(0, 200) }),
    });
    if (!response.ok) throw new Error("Speech unavailable");
    const url = URL.createObjectURL(await response.blob());
    if (speechId !== speechIdRef.current) {
      URL.revokeObjectURL(url);
      return;
    }
    const player = new Audio(url);
    player.addEventListener("ended", () => URL.revokeObjectURL(url), { once: true });
    playerRef.current = player;
    await player.play();
  }

  async function speak(textToSpeak: string) {
    if (!speakReplies || !textToSpeak.trim()) return;
    stopSpeaking();
    const speechId = speechIdRef.current;
    // Names can be in the other script, so choose the voice from the words themselves.
    const speechLanguage = (textToSpeak.match(/[\u0600-\u06FF]/g)?.length ?? 0) >
      (textToSpeak.match(/[a-z]/gi)?.length ?? 0) / 2 ? "ur" : "en";
    if (speechLanguage === "ur") {
      try {
        await playServerSpeech(textToSpeak, speechId);
        setSpeechNotice("");
        return;
      } catch {
        if (speechId !== speechIdRef.current) return;
      }
    }
    if (!("speechSynthesis" in window)) {
      setSpeechNotice(strings.speechUnavailable);
      return;
    }

    const synthesis = window.speechSynthesis;
    const getVoices = () => {
      const available = synthesis.getVoices();
      if (available.length) return Promise.resolve(available);
      return new Promise<SpeechSynthesisVoice[]>((resolve) => {
        const finish = () => {
          window.clearTimeout(timeout);
          synthesis.removeEventListener("voiceschanged", finish);
          resolve(synthesis.getVoices());
        };
        const timeout = window.setTimeout(finish, 1500);
        synthesis.addEventListener("voiceschanged", finish, { once: true });
      });
    };

    try {
      const voices = await getVoices();
      if (!voices.length) {
        setSpeechNotice(strings.speechUnavailable);
        return;
      }
      if (speechId !== speechIdRef.current) return;
      const prefix = speechLanguage;
      const voice = voices.find((candidate) => candidate.lang.toLowerCase().startsWith(prefix))
        ?? voices.find((candidate) => candidate.default)
        ?? voices[0];
      setSpeechNotice(voice.lang.toLowerCase().startsWith(prefix) ? "" : strings.speechFallback);
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = voice.lang || (speechLanguage === "ur" ? "ur-PK" : "en-US");
      utterance.voice = voice;
      utterance.onerror = (event) => {
        if (event.error !== "canceled" && event.error !== "interrupted") setSpeechNotice(strings.speechUnavailable);
      };
      synthesis.cancel();
      // Some browsers need a short gap after cancel() before accepting the next utterance.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
      if (speechId !== speechIdRef.current) return;
      synthesis.speak(utterance);
    } catch {
      setSpeechNotice(strings.speechUnavailable);
    }
  }

  function getSpokenReply(result: VoiceReply) {
    if (result.readOnly && result.action === "daily_summary" &&
        result.fields.sales !== undefined && result.fields.orders !== undefined &&
        result.fields.expenses !== undefined) {
      return language === "ur"
        ? `آج کی فروخت ${result.fields.sales} ہے۔ آرڈرز ${result.fields.orders} تھے۔ اخراجات ${result.fields.expenses} تھے۔`
        : `Today's sales were ${result.fields.sales}. There were ${result.fields.orders} orders and expenses were ${result.fields.expenses}.`;
    }
    if (result.readOnly && result.action === "check_balance" && result.fields.balance !== undefined) {
      const label = language === "ur"
        ? result.fields.balanceLabel === "Due" ? "واجب الادا" : result.fields.balanceLabel === "Advance" ? "پیشگی" : "حساب برابر"
        : result.fields.balanceLabel ?? "Balance";
      return language === "ur"
        ? `${result.fields.customer ?? ""} کا ${label} بیلنس ${result.fields.balance} ہے۔`
        : `${result.fields.customer ?? "Customer"} has a ${label.toLowerCase()} balance of ${result.fields.balance}.`;
    }
    if (result.readOnly && result.action === "check_stock") {
      const stock = (result.fields.stock ?? []).slice(0, 5);
      if (!stock.length) return strings.emptyStock;
      return stock.map((entry) => language === "ur"
        ? `${entry.name} کا اسٹاک ${entry.stock} ہے۔`
        : `${entry.name}: ${entry.stock} in stock.`).join(" ");
    }
    if (result.fields.answer) return result.fields.answer.spoken[language];
    if (result.fields.form) return result.fields.form.title[language];
    if (result.readOnly && result.ambiguities.customer?.length) return strings.candidates;
    return result.confirm_text || strings.summary;
  }

  function speakReply(result: VoiceReply) {
    if (!speakReplies) return;
    void speak(getSpokenReply(result));
  }

  function noteSaved(draftId: string, saved: SavedReply) {
    runRef.current.saved += 1;
    if (saved.canUndo !== false) runRef.current.draftIds.push(draftId);
    runRef.current.messages.push(saved.message?.[language] ?? strings.spokenSaved);
  }

  /** Ends the command: reports what was done, offers one undo for all of it, and prints if asked. */
  async function finishRun(problem = "") {
    const { messages, draftIds, saved, order, page } = runRef.current;
    runRef.current = emptyRun();
    setReply(null);
    setProgress("");
    const opened = page !== null && canOpenPage(page);
    const summary = [
      ...messages, ...(order ? [strings.printing] : []), ...(page ? [`${opened ? strings.opening : strings.noAccess} ${page}`] : []),
    ].join(" ");
    setSavedNotice(summary);
    setError(problem);
    if (draftIds.length) {
      setUndoDraftIds(draftIds);
      setUndoAvailable(true);
    }
    if (saved) onRecordsChanged();
    // The speech service takes 200 characters, so a long list is spoken as a count.
    const spokenSummary = summary.length + problem.length < 200 ? summary : `${messages.length} ${strings.tasksDone}`;
    const spoken = speak([spokenSummary, problem].filter(Boolean).join(" "));
    if (!order) {
      if (!opened) return;
      // Leaving this page stops the voice, so let it finish its few words.
      if (speakReplies) {
        await Promise.race([spoken, new Promise((resolve) => window.setTimeout(resolve, 2500))]);
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      setOpen(false);
      if (draftIds.length) window.sessionStorage.setItem(CARRIED_UNDO, JSON.stringify(draftIds));
      onOpenPage(page);
      return;
    }
    // The print dialog freezes the page, so give the spoken answer a moment to start.
    await Promise.race([spoken, new Promise((resolve) => window.setTimeout(resolve, 2500))]);
    setOpen(false);
    onPrintOrder(order, summary);
  }

  /** Shows a step that needs the user, along with what is already done. */
  function pauseRun(result: VoiceReply, problem = "") {
    const { messages, draftIds, saved, rest } = runRef.current;
    setProgress([
      messages.length ? `${strings.done}: ${messages.join(" ")}` : "",
      rest.length ? `${strings.stepsLeft}: ${rest.length}` : "",
    ].filter(Boolean).join(" · "));
    if (draftIds.length) {
      setUndoDraftIds([...draftIds]);
      setUndoAvailable(true);
    }
    if (saved) onRecordsChanged();
    applyReply(result, !problem);
    if (problem) {
      setError(problem);
      void speak(problem);
    }
  }

  /** Works through a command step by step, stopping at the first one that needs the user. */
  async function runSteps(first: VoiceReply | null) {
    const run = runRef.current;
    let current = first;
    while (true) {
      if (!current) {
        if (!run.rest.length) return finishRun();
        const [step] = run.rest.splice(0, 1);
        try {
          current = await requestJson<VoiceReply>("/api/voice/next", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ step }),
          });
          run.rest.unshift(...current.nextSteps ?? []);
        } catch (failure) {
          return finishRun([friendlyError(failure), run.rest.length ? strings.stepsSkipped : ""].filter(Boolean).join(" "));
        }
      }
      if (current.fields.order) {
        run.order = current.fields.order;
      } else if (current.fields.page) {
        run.page = current.fields.page;
      } else if (current.readOnly) {
        const onlyStep = !run.rest.length && !run.messages.length && !run.order && !run.page;
        if (onlyStep || current.ambiguities.customer?.length) return pauseRun(current);
        run.messages.push(getSpokenReply(current));
      } else {
        if (!autoSave || !current.draftId || current.needs_review) return pauseRun(current);
        try {
          noteSaved(current.draftId, await requestJson<SavedReply>("/api/voice/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ draftId: current.draftId, choices: {
              ...(current.fields.product ? { product: productChoice(current.fields.product) } : {}),
              ...(current.action === "add_customer" && current.fields.customer
                ? { createCustomerName: current.fields.customer } : {}),
            } }),
          }));
        } catch (failure) {
          return pauseRun(current, friendlyError(failure));
        }
      }
      current = null;
    }
  }

  async function handleReply(result: VoiceReply) {
    runRef.current = emptyRun(result.nextSteps);
    await runSteps(result);
  }

  /** Closes an answer; when it was one step of a longer command, the next steps follow. */
  async function closeAnswer() {
    const run = runRef.current;
    if (!reply || (!run.rest.length && !run.messages.length && !run.order && !run.page)) {
      setReply(null);
      setProgress("");
      return;
    }
    if (reply.fields.balance !== undefined || reply.fields.answer) run.messages.push(getSpokenReply(reply));
    setBusy(true);
    setReply(null);
    try {
      await runSteps(null);
    } finally {
      setBusy(false);
    }
  }

  function showFailure(failure: unknown) {
    setError(friendlyError(failure));
    void speak(friendlyError(failure));
  }

  function applyReply(result: VoiceReply, announce = true) {
    setReply(result);
    setAmount(result.fields.amount ?? "");
    setCustomerId(result.action === "add_customer" ? "" : result.fields.customerId ?? "");
    setCustomerName(result.fields.customer ?? "");
    setCreateCustomer(result.action === "add_customer");
    setNote(result.fields.note ?? "");
    setDiscount(result.fields.discount ?? "");
    setFormValues(result.fields.form?.values ?? null);
    const spokenProduct = result.fields.product;
    setProduct(spokenProduct ? {
      name: spokenProduct.name, category: spokenProduct.category, price: spokenProduct.price,
      costPrice: spokenProduct.costPrice, stock: spokenProduct.stock, unit: spokenProduct.unit,
    } : null);
    const parsedDate = result.fields.date ? new Date(result.fields.date) : null;
    setDate(parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate.toISOString().slice(0, 10) : todayInput());
    setCategoryId(result.fields.category?.id ? String(result.fields.category.id) : "");
    setResolvedItems(result.fields.items ?? []);
    setItems((result.fields.items ?? []).map((item) => {
      const selected = item.candidateProducts.find((candidate) => candidate.id === item.resolvedProductId);
      return {
        productId: item.resolvedProductId ? String(item.resolvedProductId) : "",
        quantity: item.quantity,
        unit: item.inputUnit,
        unitPrice: item.price ?? (result.action === "update_price" ? "" : selected?.price) ?? "",
      };
    }));
    // A form has a button that names what it does; pressing it is the review.
    setReviewed(!result.needs_review || Boolean(result.fields.form));
    setError("");
    setSpeechNotice("");
    // Browser speech is blocked unless it follows a user gesture. Audio submissions
    // complete asynchronously, so queue the spoken answer as soon as the response arrives.
    if (announce) speakReply(result);
  }

  async function sendText() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    setSavedNotice("");
    try {
      await handleReply(await requestJson<VoiceReply>("/api/voice/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.trim(), replyLanguage: language }),
      }));
      setText("");
    } catch (failure) {
      showFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  function friendlyError(failure: unknown) {
    if (failure instanceof DOMException && failure.name === "NotAllowedError") return strings.permission;
    if (language === "ur" && failure instanceof RequestError) {
      return failure.spoken ?? urduErrors.find(([pattern]) => pattern.test(failure.message))?.[1] ?? strings.tryAgain;
    }
    return failure instanceof Error ? failure.message : strings.tryAgain;
  }

  async function sendAudio(blob: Blob) {
    if (!blob.size) {
      setError(strings.noSpeech);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const mimeType = blob.type.split(";")[0] || "audio/webm";
      const extension = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "mp4" : mimeType.includes("mpeg") ? "mp3" : mimeType.includes("wav") ? "wav" : "webm";
      const audio = new File([blob], `recording.${extension}`, { type: mimeType });
      const form = new FormData();
      form.append("audio", audio);
      form.append("replyLanguage", language);
      await handleReply(await requestJson<VoiceReply>("/api/voice/command", { method: "POST", body: form }));
    } catch (failure) {
      showFailure(failure);
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    setError("");
    setSavedNotice("");
    stopSpeaking();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(strings.unsupported);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // Browser noise filters cut quiet words; the speech models cope better with the raw voice.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
      });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : null;
      if (!mimeType) {
        stream.getTracks().forEach((track) => track.stop());
        setError(strings.unsupported);
        return;
      }
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      recorderRef.current = recorder;
      chunksRef.current = [];
      discardRef.current = false;
      setSeconds(0);
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        discardRef.current = true;
        stopRecording();
        setError(strings.tryAgain);
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.onstop = () => {
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        if (discardRef.current) return;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        void sendAudio(blob);
      };
      recorder.start();
      setRecording(true);
      let startedAt: number | null = null;
      let measureLevel: (() => number) | null = null;
      try {
        const audioContext = new AudioContext();
        audioContextRef.current = audioContext;
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 2048;
        audioContext.createMediaStreamSource(stream).connect(analyser);
        void audioContext.resume();
        const samples = new Float32Array(analyser.fftSize);
        measureLevel = () => {
          analyser.getFloatTimeDomainData(samples);
          return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
        };
      } catch {
        // Without audio analysis the user can still stop by tapping the mic.
      }
      const detect = createSilenceDetector();
      timerRef.current = window.setInterval(() => {
        const now = performance.now();
        startedAt ??= now;
        setSeconds(Math.floor((now - startedAt) / 1000));
        const listeningForSpeech = measureLevel && audioContextRef.current?.state === "running";
        const decision = listeningForSpeech
          ? detect(measureLevel!(), now)
          : now - startedAt >= MAX_RECORDING_MS ? "finished" : "listening";
        if (decision === "listening") return;
        if (decision === "no-speech") {
          discardRef.current = true;
          setError(strings.noSpeech);
        }
        stopRecording();
      }, 50);
    } catch (failure) {
      setError(friendlyError(failure));
    }
  }

  async function chooseReadCustomer(candidate: CustomerCandidate) {
    if (!reply) return;
    setBusy(true);
    setError("");
    try {
      const result = await requestJson<{ action: string; fields: VoiceFields; readOnly: true }>("/api/voice/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check_balance", customerId: candidate.id }),
      });
      const updatedReply = { ...reply, fields: result.fields, ambiguities: {}, needs_review: false };
      setReply(updatedReply);
      speakReply(updatedReply);
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!reply?.draftId || busy) return;
    stopSpeaking();
    setBusy(true);
    setError("");
    try {
      const choices = {
        ...(customerId ? { customerId } : {}),
        ...(createCustomer && customerName.trim() ? { createCustomerName: customerName.trim() } : {}),
        ...(amount.trim() && (!["add_bill", "add_credit"].includes(reply.action) ||
          resolvedItems.some((item) => item.name === "Quick sale")) ? { amount } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(date ? { date: new Date(`${date}T12:00:00`).toISOString() } : {}),
        ...(categoryId ? { categoryId: Number(categoryId) } : {}),
        ...(saleAction ? { discount: discount.trim() } : {}),
        ...(formValues ? { form: formValues } : {}),
        reviewed,
        ...(product ? { product: productChoice(product) } : {}),
        ...(items.length ? { items: items.map((item) => ({
          productId: Number(item.productId),
          quantity: item.quantity,
          unit: item.unit,
          ...(item.unitPrice.trim() && !stockAction ? { unitPrice: item.unitPrice } : {}),
        })) } : {}),
      };
      const saved = await requestJson<SavedReply>("/api/voice/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId: reply.draftId, choices }),
      });
      noteSaved(reply.draftId, saved);
      setReply(null);
      await runSteps(null);
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function cancelDraft() {
    stopSpeaking();
    if (!reply?.draftId) {
      setReply(null);
      return;
    }
    setBusy(true);
    try {
      await requestJson("/api/voice/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId: reply.draftId }),
      });
      // Later steps may build on this one, so cancelling it stops them as well.
      await finishRun(runRef.current.rest.length ? strings.stepsSkipped : "");
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!undoDraftIds.length) return;
    setBusy(true);
    const problems: string[] = [];
    // Newest first: a sale has to be reversed before the stock it was sold from.
    for (const draftId of [...undoDraftIds].reverse()) {
      try {
        await requestJson("/api/voice/undo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ draftId }),
        });
      } catch (failure) {
        problems.push(friendlyError(failure));
      }
    }
    setUndoAvailable(false);
    setUndoDraftIds([]);
    setUndoConfirm(false);
    setSavedNotice(problems.length < undoDraftIds.length ? strings.undone : "");
    setError(problems.length ? `${strings.partlyUndone} ${problems.join(" ")}` : "");
    onRecordsChanged();
    setBusy(false);
  }

  function updateItem(index: number, patch: Partial<EditableItem>) {
    setItems((current) => current.map((item, currentIndex) => currentIndex === index ? { ...item, ...patch } : item));
  }

  const stockAction = reply?.action === "add_stock" || reply?.action === "remove_stock";
  const priceAction = reply?.action === "update_price";
  const saleAction = reply?.action === "add_bill" || reply?.action === "add_credit";
  const form = reply?.fields.form;
  const canSave = Boolean(reply?.draftId) && !busy &&
    (!form || Boolean(formValues && isFormComplete(form, formValues))) &&
    (!reply?.needs_review || reviewed) &&
    (reply?.action !== "add_expense" || Boolean(amount.trim() && note.trim() && categoryId)) &&
    (reply?.action !== "receive_payment" || Boolean(amount.trim() && (customerId || createCustomer && customerName.trim()))) &&
    (reply?.action !== "add_credit" || Boolean(customerId || createCustomer && customerName.trim())) &&
    (reply?.action !== "add_product" || Boolean(product?.name.trim() && product.category.trim() && Number(product.price) > 0)) &&
    (Boolean(form) || !stockAction || Boolean(items.length && items.every((item) => item.productId && Number(item.quantity) > 0))) &&
    (!priceAction || Boolean(items.length && items.every((item) => item.productId && Number(item.unitPrice) > 0))) &&
    (reply?.action !== "add_customer" || Boolean(customerName.trim())) &&
    (!["add_bill", "add_credit"].includes(reply?.action ?? "") ||
      Boolean(items.length && items.every((item) => item.productId && item.quantity && item.unitPrice)));

  return <>
    <button className="voice-launcher-desktop" type="button" aria-label={strings.voice} onClick={() => setOpen(true)}>
      <Mic size={24} /><span>{strings.voice}</span>
    </button>
    <button className="voice-launcher-mobile" type="button" aria-label={strings.voice} onClick={() => setOpen(true)}>
      <Mic size={22} />
    </button>
    {undoAvailable && <button className="voice-undo-toast" type="button" onClick={() => setUndoConfirm(true)}><RotateCcw size={15} />{strings.undo}</button>}
    {open && <div className="voice-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy && !recording) setOpen(false); }}>
      <section className={`voice-sheet ${language === "ur" ? "voice-rtl" : ""}`} dir={direction} role="dialog" aria-modal="true" aria-labelledby="voice-title">
        <header className="voice-sheet-header">
          <div><p className="eyebrow">{strings.voice}</p><h2 id="voice-title">{reply ? strings.reviewTitle : strings.voice}</h2></div>
          <button type="button" className="icon-button" aria-label={strings.cancel} disabled={busy || recording} onClick={() => setOpen(false)}><X size={19} /></button>
        </header>
        {!enabled && <p className="voice-alert" role="status">{strings.disabled}</p>}
        {!reply && <>
          <p className="voice-intro">{autoSave ? strings.autoIntro : strings.summary}</p>
          <button className={`voice-record-button ${recording ? "voice-recording" : ""}`} type="button" disabled={!enabled || busy} aria-label={recording ? strings.tapStop : strings.voice} onClick={() => recording ? stopRecording() : void startRecording()}>
            {recording ? <MicOff size={28} /> : <Mic size={30} />}
          </button>
          {recording && <div className="voice-recording-status" role="status"><span />{strings.recording} · 00:{String(seconds).padStart(2, "0")}<small>{strings.tapStop}</small></div>}
          {describeUsage() && <p className="voice-usage">{describeUsage()}</p>}
          {busy && <p className="voice-loading" role="status">{strings.working}</p>}
          <div className="voice-settings-row">
            <label>{strings.language}<select value={language} onChange={(event) => onLanguageChange(event.target.value as VoiceLanguage)}><option value="en">English</option><option value="ur">اردو</option></select></label>
            <label className="voice-toggle"><input type="checkbox" checked={speakReplies} onChange={(event) => onSpeakRepliesChange(event.target.checked)} />{strings.speak}</label>
            <label className="voice-toggle"><input type="checkbox" checked={autoSave} onChange={(event) => onAutoSaveChange(event.target.checked)} />{strings.autoSave}</label>
          </div>
          {speechNotice && <p className="voice-intro" role="status">{speechNotice}</p>}
          <label className="voice-text-label">{strings.typeInstead}<textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={500} rows={3} placeholder={language === "ur" ? "اپنی درخواست لکھیں" : kitchen
            ? "make a recipe burger with 150 gram chicken and 1 bun, price 450 · bought 10 kg chicken for 6500 · profit today"
            : "add 10 chips in stock · sell 2 chips · bought 24 cola for 1200 · profit today"} /></label>
          <button className="button button-accent voice-submit" type="button" disabled={!enabled || !text.trim() || busy} onClick={() => void sendText()}><Send size={17} />{busy ? strings.working : strings.send}</button>
        </>}
        {reply && <>
          {progress && <p className="voice-saved" role="status">{progress}</p>}
          <p className="voice-intro">{getSpokenReply(reply)}</p>
          {reply.transcript && <div className="voice-transcript"><small>{language === "ur" ? "سنی گئی بات" : "Transcript"}</small><p>{reply.transcript}</p></div>}
          {reply.readOnly && <div className="voice-read-result">
            {reply.action === "check_balance" && reply.fields.balance !== undefined
              ? <><strong>{reply.fields.customer}</strong><b>{reply.fields.balanceLabel}: {reply.fields.balance}</b></>
              : reply.action === "daily_summary"
                ? <><div><span>{language === "ur" ? "آج کی فروخت" : "Today's sales"}</span><b>{reply.fields.sales}</b></div><div><span>{language === "ur" ? "آرڈرز" : "Orders"}</span><b>{reply.fields.orders}</b></div><div><span>{language === "ur" ? "اخراجات" : "Expenses"}</span><b>{reply.fields.expenses}</b></div></>
                : reply.action === "check_stock"
                  ? reply.fields.stock?.length
                    ? reply.fields.stock.map((entry) => <div key={entry.name}><span>{entry.name}</span><b>{entry.stock} {entry.unit.toLowerCase()}</b></div>)
                    : <span>{strings.emptyStock}</span>
                  : reply.fields.answer
                    ? <><strong>{reply.fields.answer.title[language]}</strong>{reply.fields.answer.rows.map((entry, index) =>
                      <div key={index}><span>{entry.label[language]}</span><b>{entry.value}</b></div>)}</>
                    : null}
            {reply.ambiguities.customer?.length ? <><strong>{strings.candidates}</strong>{reply.ambiguities.customer.map((candidate) => <button key={candidate.id} className="voice-choice-button" type="button" disabled={busy} onClick={() => void chooseReadCustomer(candidate)}>{candidate.name}</button>)}</> : null}
          </div>}
          {form && formValues && <VoiceFormEditor form={form} values={formValues} language={language} onChange={setFormValues} />}
          {!reply.readOnly && !form && <>
            {product && <div className="voice-choice-grid">
              <label>{strings.productName}<input value={product.name} maxLength={160} onChange={(event) => setProduct({ ...product, name: event.target.value })} /></label>
              <label>{strings.productCategory}<input list="voice-product-categories" value={product.category} maxLength={80} onChange={(event) => setProduct({ ...product, category: event.target.value })} /></label>
              <datalist id="voice-product-categories">{(reply.fields.product?.categories ?? []).map((name) => <option key={name} value={name} />)}</datalist>
              <label>{strings.price}<input inputMode="decimal" value={product.price} onChange={(event) => setProduct({ ...product, price: event.target.value })} /></label>
              <label>{strings.costPrice}<input inputMode="decimal" value={product.costPrice} onChange={(event) => setProduct({ ...product, costPrice: event.target.value })} /></label>
              <label>{strings.stock}<input inputMode="decimal" value={product.stock} onChange={(event) => setProduct({ ...product, stock: event.target.value })} /></label>
              <label>{strings.unit}<select value={product.unit} onChange={(event) => setProduct({ ...product, unit: event.target.value as ProductDraft["unit"] })}>
                <option value="KG">kg</option><option value="PIECE">piece</option><option value="LITER">liter</option>
              </select></label>
            </div>}
            {!product && !stockAction && !priceAction && <div className="voice-summary-grid">
              <span><small>{strings.amount}</small><strong>{reply.action === "receive_payment" || reply.action === "add_expense" || reply.action === "add_customer" || resolvedItems.some((item) => item.name === "Quick sale")
                ? <input aria-label={strings.amount} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
                : amount || "—"}</strong></span>
              <span><small>{strings.customer}</small><strong>{customerName || "—"}</strong></span>
              <span><small>{strings.note}</small><strong>{note || "—"}</strong></span>
            </div>}
            {["add_credit", "receive_payment", "add_customer"].includes(reply.action) || reply.fields.customer ? <div className="voice-customer-choice">
              {reply.fields.customerCandidates?.length ? <div className="voice-candidate-group"><strong>{strings.candidates}</strong>{reply.fields.customerCandidates.map((candidate) => <button key={candidate.id} className={`voice-choice-button ${customerId === candidate.id ? "selected" : ""}`} type="button" onClick={() => { setCustomerId(candidate.id); setCreateCustomer(false); }}>{candidate.name}</button>)}</div> : null}
              {reply.action === "add_customer" || !reply.fields.customerId && !reply.fields.customerCandidates?.length ? <label className="voice-create-customer"><span><input type="checkbox" checked={createCustomer} onChange={(event) => { setCreateCustomer(event.target.checked); if (event.target.checked) setCustomerId(""); }} />{strings.createCustomer}</span><input aria-label={strings.name} value={customerName} onChange={(event) => setCustomerName(event.target.value)} placeholder={strings.name} /></label> : null}
            </div> : null}
            {reply.action === "add_expense" && <>
              <label className="voice-field">{strings.category}<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                <option value="">{language === "ur" ? "قسم منتخب کریں" : "Choose category"}</option>
                {(reply.fields.categoryCandidates ?? []).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
              </select></label>
              <label className="voice-field">{strings.date}<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
            </>}
            {reply.action === "add_expense" || reply.action === "receive_payment" || reply.action === "add_bill" || reply.action === "add_credit" ? <label className="voice-field">{strings.note}<textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} /></label> : null}
            {saleAction && <label className="voice-field">{strings.discount}<input value={discount} maxLength={20} placeholder="50 / 10%" onChange={(event) => setDiscount(event.target.value)} /></label>}
            {resolvedItems.map((item, index) => {
              const candidate = item.candidateProducts.find((product) => product.id === Number(items[index]?.productId));
              return <fieldset className="voice-item-editor" key={`${item.name}-${index}`}>
                <legend>{item.name}</legend>
                <div className="voice-choice-grid">
                  <label>{strings.product}<select value={items[index]?.productId ?? ""} onChange={(event) => updateItem(index, { productId: event.target.value, unit: item.candidateProducts.find((product) => product.id === Number(event.target.value))?.unit ?? items[index]?.unit ?? "PIECE", unitPrice: priceAction ? items[index]?.unitPrice ?? "" : item.candidateProducts.some((product) => product.id === Number(event.target.value) && product.name === "Quick sale") ? item.price ?? "" : item.candidateProducts.find((product) => product.id === Number(event.target.value))?.price ?? "" })}>
                    <option value="">{language === "ur" ? "منتخب کریں" : "Choose product"}</option>
                    {item.candidateProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.price} / {product.unit.toLowerCase()}</option>)}
                  </select></label>
                  {!priceAction && <><label>{strings.quantity}<input inputMode="decimal" value={items[index]?.quantity ?? ""} onChange={(event) => updateItem(index, { quantity: event.target.value })} /></label>
                  <label>{strings.unit}<select value={items[index]?.unit ?? ""} onChange={(event) => updateItem(index, { unit: event.target.value })}>
                    <option value="KG">kg</option><option value="GRAM">gram</option><option value="PIECE">piece</option><option value="DOZEN">dozen</option><option value="LITER">liter</option>
                  </select></label></>}
                  {!stockAction && <label>{priceAction ? strings.newPrice : strings.price}<input inputMode="decimal" value={items[index]?.unitPrice ?? ""} onChange={(event) => updateItem(index, { unitPrice: event.target.value })} /></label>}
                </div>
                {item.needsPriceChoice && candidate && <div className="voice-price-options">
                  <span>{language === "ur" ? "بولی گئی قیمت" : "Spoken"}: {item.price} · {language === "ur" ? "فہرست کی قیمت" : "Catalog"}: {candidate.price}</span>
                  <button type="button" className="button button-outline" onClick={() => updateItem(index, { unitPrice: candidate.price })}>{strings.useCatalog}</button>
                  <button type="button" className="button button-outline" onClick={() => updateItem(index, { unitPrice: item.price ?? "" })}>{strings.useSpoken}</button>
                </div>}
              </fieldset>;
            })}
            {reply.needs_review && <label className="voice-review-check"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} />{strings.review}</label>}
          </>}
          {reply.readOnly && <button className="button button-outline voice-submit" type="button" disabled={busy} onClick={() => void closeAnswer()}>{strings.cancel}</button>}
          {!reply.readOnly && <div className="voice-actions">
            <button className={`button ${form?.danger ? "button-outline" : "button-danger"}`} type="button" disabled={busy} onClick={() => void cancelDraft()}>{strings.cancel}</button>
            <button className={`button ${form?.danger ? "button-danger" : "button-accent"}`} type="button" aria-label={form?.button?.[language] ?? strings.confirmLabel} disabled={!canSave} onClick={() => void confirm()}><Check size={18} />{busy ? strings.working : form?.button?.[language] ?? strings.save}</button>
          </div>}
        </>}
        {speechNotice && reply && <p className="voice-intro" role="status">{speechNotice}</p>}
        {savedNotice && !reply && <p className="voice-saved" role="status"><Check size={16} />{savedNotice}</p>}
        {error && <p className="voice-alert" role="alert">{error}</p>}
      </section>
    </div>}
    {undoConfirm && <div className="voice-backdrop voice-undo-backdrop"><section className="voice-undo-dialog" dir={direction} role="alertdialog" aria-modal="true">
      <h2>{strings.undoConfirm}</h2>
      <div className="voice-actions"><button type="button" className="button button-outline" onClick={() => setUndoConfirm(false)}>{strings.cancel}</button><button type="button" className="button button-danger" disabled={busy} onClick={() => void undo()}>{strings.confirmUndo}</button></div>
    </section></div>}
  </>;
}
