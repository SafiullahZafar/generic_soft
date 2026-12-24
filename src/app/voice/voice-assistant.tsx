"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, MicOff, RotateCcw, Send, X } from "lucide-react";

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
type VoiceFields = {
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
};
type VoiceReply = {
  draftId: string | null;
  action: string;
  fields: VoiceFields;
  confirm_text: string;
  needs_review: boolean;
  ambiguities: { customer?: CustomerCandidate[]; items?: DraftItem[] };
  transcript?: string;
  readOnly?: boolean;
};
type EditableItem = { productId: string; quantity: string; unit: string; unitPrice: string };

const translations = {
  en: {
    voice: "Voice",
    recording: "Recording",
    tapStop: "Tap the mic to stop",
    typeInstead: "Type instead",
    send: "Understand",
    listening: "Listening…",
    save: "Save record",
    cancel: "Cancel",
    review: "I reviewed the highlighted fields",
    amount: "Amount",
    customer: "Customer",
    note: "Note",
    date: "Date",
    category: "Expense category",
    product: "Product",
    quantity: "Quantity",
    unit: "Unit",
    price: "Unit price",
    useCatalog: "Use catalog price",
    useSpoken: "Use spoken price",
    createCustomer: "Create a new customer",
    name: "Customer name",
    speak: "Speak replies",
    language: "Language",
    saveUndo: "Saved. You can undo this voice record for 2 minutes.",
    undo: "Undo",
    undoConfirm: "Undo this voice record? Stock and ledger changes will be reversed.",
    confirmUndo: "Confirm undo",
    permission: "Microphone permission denied. You can type instead.",
    unsupported: "Microphone recording is not supported in this browser. You can type instead.",
    noSpeech: "No clear speech was heard. Please try again or type instead.",
    busy: "Voice service is busy. Please try again in a moment.",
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
    tapStop: "روکنے کے لیے مائیک دبائیں",
    typeInstead: "متن لکھیں",
    send: "سمجھیں",
    listening: "سن رہا ہے…",
    save: "ریکارڈ محفوظ کریں",
    cancel: "منسوخ",
    review: "میں نے نمایاں معلومات چیک کر لی ہیں",
    amount: "رقم",
    customer: "گاہک",
    note: "تفصیل",
    date: "تاریخ",
    category: "خرچ کی قسم",
    product: "مصنوعہ",
    quantity: "مقدار",
    unit: "اکائی",
    price: "فی اکائی قیمت",
    useCatalog: "فہرست کی قیمت",
    useSpoken: "بولی گئی قیمت",
    createCustomer: "نیا گاہک بنائیں",
    name: "گاہک کا نام",
    speak: "جواب آواز میں سنائیں",
    language: "زبان",
    saveUndo: "محفوظ ہو گیا۔ دو منٹ تک اسے واپس کیا جا سکتا ہے۔",
    undo: "واپس کریں",
    undoConfirm: "کیا یہ ریکارڈ واپس کرنا ہے؟ اسٹاک اور کھاتے کی تبدیلیاں واپس ہوں گی۔",
    confirmUndo: "واپس کرنے کی تصدیق",
    permission: "مائیکروفون کی اجازت نہیں ملی۔ آپ متن لکھ سکتے ہیں۔",
    unsupported: "اس براؤزر میں ریکارڈنگ دستیاب نہیں۔ آپ متن لکھ سکتے ہیں۔",
    noSpeech: "واضح آواز نہیں ملی۔ دوبارہ کوشش کریں یا متن لکھیں۔",
    busy: "آواز کی سروس مصروف ہے۔ تھوڑی دیر بعد کوشش کریں۔",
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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : `Request failed (${response.status}).`;
    const error = new Error(message);
    error.name = `Http${response.status}`;
    throw error;
  }
  return body as T;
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
}: {
  language: VoiceLanguage;
  onLanguageChange: (language: VoiceLanguage) => void;
  speakReplies: boolean;
  onSpeakRepliesChange: (enabled: boolean) => void;
}) {
  const [enabled, setEnabled] = useState(false);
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
  const [date, setDate] = useState(todayInput);
  const [categoryId, setCategoryId] = useState("");
  const [items, setItems] = useState<EditableItem[]>([]);
  const [resolvedItems, setResolvedItems] = useState<DraftItem[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [speechNotice, setSpeechNotice] = useState("");
  const [undoConfirm, setUndoConfirm] = useState(false);
  const [undoAvailable, setUndoAvailable] = useState(false);
  const [undoDraftId, setUndoDraftId] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const strings = translations[language];
  const direction = language === "ur" ? "rtl" : "ltr";

  useEffect(() => {
    let active = true;
    requestJson<{ enabled: boolean }>("/api/voice/status")
      .then((result) => { if (active) setEnabled(result.enabled); })
      .catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!undoAvailable) return;
    const timeout = window.setTimeout(() => {
      setUndoAvailable(false);
      setUndoDraftId("");
    }, 120_000);
    return () => window.clearTimeout(timeout);
  }, [undoAvailable]);

  const stopRecording = useCallback(() => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function speak(textToSpeak: string) {
    if (!speakReplies || !textToSpeak.trim()) return;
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
      const prefix = language === "ur" ? "ur" : "en";
      const voice = voices.find((candidate) => candidate.lang.toLowerCase().startsWith(prefix))
        ?? voices.find((candidate) => candidate.default)
        ?? voices[0];
      setSpeechNotice(voice.lang.toLowerCase().startsWith(prefix) ? "" : strings.speechFallback);
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      utterance.lang = voice.lang || (language === "ur" ? "ur-PK" : "en-US");
      utterance.voice = voice;
      utterance.onerror = () => setSpeechNotice(strings.speechUnavailable);
      synthesis.cancel();
      // Some browsers need a short gap after cancel() before accepting the next utterance.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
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
    return result.confirm_text || strings.summary;
  }

  function speakReply(result: VoiceReply) {
    if (!speakReplies) return;
    void speak(getSpokenReply(result));
  }

  function applyReply(result: VoiceReply) {
    setReply(result);
    setAmount(result.fields.amount ?? "");
    setCustomerId(result.action === "add_customer" ? "" : result.fields.customerId ?? "");
    setCustomerName(result.fields.customer ?? "");
    setCreateCustomer(result.action === "add_customer");
    setNote(result.fields.note ?? "");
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
        unitPrice: item.price ?? selected?.price ?? "",
      };
    }));
    setReviewed(!result.needs_review);
    setError("");
    setSpeechNotice("");
    // Browser speech is blocked unless it follows a user gesture. Audio submissions
    // complete asynchronously, so queue the spoken answer as soon as the response arrives.
    speakReply(result);
  }

  async function sendText() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      applyReply(await requestJson<VoiceReply>("/api/voice/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.trim() }),
      }));
      setText("");
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  function friendlyError(failure: unknown) {
    if (failure instanceof DOMException && failure.name === "NotAllowedError") return strings.permission;
    if (failure instanceof Error && failure.name === "Http503") return `${strings.busy} ${failure.message}`;
    if (failure instanceof Error && (failure.name === "Http422" || failure.name === "Http415" || failure.name === "Http413")) return `${strings.noSpeech} ${failure.message}`;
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
      form.append("language", "ur");
      applyReply(await requestJson<VoiceReply>("/api/voice/command", { method: "POST", body: form }));
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(strings.unsupported);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      chunksRef.current = [];
      setSeconds(0);
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setError(strings.tryAgain);
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
      };
      recorder.onstop = () => {
        setRecording(false);
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        void sendAudio(blob);
      };
      recorder.start();
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setSeconds((current) => {
          if (current + 1 >= 12) stopRecording();
          return Math.min(current + 1, 12);
        });
      }, 1000);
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
        reviewed,
        ...(items.length ? { items: items.map((item) => ({
          productId: Number(item.productId),
          quantity: item.quantity,
          unit: item.unit,
          ...(item.unitPrice.trim() ? { unitPrice: item.unitPrice } : {}),
        })) } : {}),
      };
      await requestJson("/api/voice/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId: reply.draftId, choices }),
      });
      setUndoDraftId(reply.draftId);
      setUndoAvailable(true);
      setReply(null);
      setError(strings.saveUndo);
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function cancelDraft() {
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
      setReply(null);
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!undoDraftId) return;
    setBusy(true);
    try {
      await requestJson("/api/voice/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftId: undoDraftId }),
      });
      setUndoAvailable(false);
      setUndoDraftId("");
      setUndoConfirm(false);
      setError(language === "ur" ? "ریکارڈ واپس کر دیا گیا۔" : "Voice record undone.");
    } catch (failure) {
      setError(friendlyError(failure));
    } finally {
      setBusy(false);
    }
  }

  function updateItem(index: number, patch: Partial<EditableItem>) {
    setItems((current) => current.map((item, currentIndex) => currentIndex === index ? { ...item, ...patch } : item));
  }

  const canSave = Boolean(reply?.draftId) && !busy &&
    (!reply?.needs_review || reviewed) &&
    (reply?.action !== "add_expense" || Boolean(amount.trim() && note.trim() && categoryId)) &&
    (reply?.action !== "receive_payment" || Boolean(amount.trim() && (customerId || createCustomer && customerName.trim()))) &&
    (reply?.action !== "add_credit" || Boolean(customerId || createCustomer && customerName.trim())) &&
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
    {open && <div className="voice-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setOpen(false); }}>
      <section className={`voice-sheet ${language === "ur" ? "voice-rtl" : ""}`} dir={direction} role="dialog" aria-modal="true" aria-labelledby="voice-title">
        <header className="voice-sheet-header">
          <div><p className="eyebrow">{strings.voice}</p><h2 id="voice-title">{reply ? strings.reviewTitle : strings.voice}</h2></div>
          <button type="button" className="icon-button" aria-label={strings.cancel} disabled={busy || recording} onClick={() => setOpen(false)}><X size={19} /></button>
        </header>
        {!enabled && <p className="voice-alert" role="status">{strings.disabled}</p>}
        {!reply && <>
          <p className="voice-intro">{strings.summary}</p>
          <button className={`voice-record-button ${recording ? "voice-recording" : ""}`} type="button" disabled={!enabled || busy} aria-label={recording ? strings.tapStop : strings.voice} onClick={() => recording ? stopRecording() : void startRecording()}>
            {recording ? <MicOff size={28} /> : <Mic size={30} />}
          </button>
          {recording && <div className="voice-recording-status" role="status"><span />{strings.recording} · 00:{String(seconds).padStart(2, "0")} / 00:12<small>{strings.tapStop}</small></div>}
          {busy && <p className="voice-loading" role="status">{strings.listening}</p>}
          <div className="voice-settings-row">
            <label>{strings.language}<select value={language} onChange={(event) => onLanguageChange(event.target.value as VoiceLanguage)}><option value="en">English</option><option value="ur">اردو</option></select></label>
            <label className="voice-toggle"><input type="checkbox" checked={speakReplies} onChange={(event) => onSpeakRepliesChange(event.target.checked)} />{strings.speak}</label>
          </div>
          {speechNotice && <p className="voice-intro" role="status">{speechNotice}</p>}
          <label className="voice-text-label">{strings.typeInstead}<textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} rows={3} placeholder={language === "ur" ? "اپنی درخواست لکھیں" : "Describe the sale, payment, expense, or customer"} /></label>
          <button className="button button-accent voice-submit" type="button" disabled={!enabled || !text.trim() || busy} onClick={() => void sendText()}><Send size={17} />{busy ? strings.listening : strings.send}</button>
        </>}
        {reply && <>
          <p className="voice-intro">{reply.confirm_text || strings.summary}</p>
          {reply.transcript && <div className="voice-transcript"><small>{language === "ur" ? "سنی گئی بات" : "Transcript"}</small><p>{reply.transcript}</p></div>}
          {reply.readOnly && <div className="voice-read-result">
            {reply.action === "check_balance" && reply.fields.balance !== undefined
              ? <><strong>{reply.fields.customer}</strong><b>{reply.fields.balanceLabel}: {reply.fields.balance}</b></>
              : reply.action === "daily_summary"
                ? <><div><span>{language === "ur" ? "آج کی فروخت" : "Today's sales"}</span><b>{reply.fields.sales}</b></div><div><span>{language === "ur" ? "آرڈرز" : "Orders"}</span><b>{reply.fields.orders}</b></div><div><span>{language === "ur" ? "اخراجات" : "Expenses"}</span><b>{reply.fields.expenses}</b></div></>
                : null}
            {reply.ambiguities.customer?.length ? <><strong>{strings.candidates}</strong>{reply.ambiguities.customer.map((candidate) => <button key={candidate.id} className="voice-choice-button" type="button" disabled={busy} onClick={() => void chooseReadCustomer(candidate)}>{candidate.name}</button>)}</> : null}
          </div>}
          {!reply.readOnly && <>
            <div className="voice-summary-grid">
              <span><small>{strings.amount}</small><strong>{reply.action === "receive_payment" || reply.action === "add_expense" || reply.action === "add_customer" || resolvedItems.some((item) => item.name === "Quick sale")
                ? <input aria-label={strings.amount} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
                : amount || "—"}</strong></span>
              <span><small>{strings.customer}</small><strong>{customerName || "—"}</strong></span>
              <span><small>{strings.note}</small><strong>{note || "—"}</strong></span>
            </div>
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
            {resolvedItems.map((item, index) => {
              const candidate = item.candidateProducts.find((product) => product.id === Number(items[index]?.productId));
              return <fieldset className="voice-item-editor" key={`${item.name}-${index}`}>
                <legend>{item.name}</legend>
                <div className="voice-choice-grid">
                  <label>{strings.product}<select value={items[index]?.productId ?? ""} onChange={(event) => updateItem(index, { productId: event.target.value, unit: item.candidateProducts.find((product) => product.id === Number(event.target.value))?.unit ?? items[index]?.unit ?? "PIECE", unitPrice: item.candidateProducts.find((product) => product.id === Number(event.target.value))?.price ?? "" })}>
                    <option value="">{language === "ur" ? "منتخب کریں" : "Choose product"}</option>
                    {item.candidateProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.price} / {product.unit.toLowerCase()}</option>)}
                  </select></label>
                  <label>{strings.quantity}<input inputMode="decimal" value={items[index]?.quantity ?? ""} onChange={(event) => updateItem(index, { quantity: event.target.value })} /></label>
                  <label>{strings.unit}<select value={items[index]?.unit ?? ""} onChange={(event) => updateItem(index, { unit: event.target.value })}>
                    <option value="KG">kg</option><option value="GRAM">gram</option><option value="PIECE">piece</option><option value="DOZEN">dozen</option><option value="LITER">liter</option>
                  </select></label>
                  <label>{strings.price}<input inputMode="decimal" value={items[index]?.unitPrice ?? ""} onChange={(event) => updateItem(index, { unitPrice: event.target.value })} /></label>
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
          {reply.readOnly && <button className="button button-outline voice-submit" type="button" onClick={() => setReply(null)}>{strings.cancel}</button>}
          {!reply.readOnly && <div className="voice-actions">
            <button className="button button-danger" type="button" disabled={busy} onClick={() => void cancelDraft()}>{strings.cancel}</button>
            <button className="button button-accent" type="button" aria-label={strings.confirmLabel} disabled={!canSave} onClick={() => void confirm()}><Check size={18} />{busy ? strings.listening : strings.save}</button>
          </div>}
        </>}
        {speechNotice && reply && <p className="voice-intro" role="status">{speechNotice}</p>}
        {error && <p className="voice-alert" role="alert">{error}</p>}
      </section>
    </div>}
    {undoConfirm && <div className="voice-backdrop voice-undo-backdrop"><section className="voice-undo-dialog" dir={direction} role="alertdialog" aria-modal="true">
      <h2>{strings.undoConfirm}</h2>
      <div className="voice-actions"><button type="button" className="button button-outline" onClick={() => setUndoConfirm(false)}>{strings.cancel}</button><button type="button" className="button button-danger" disabled={busy} onClick={() => void undo()}>{strings.confirmUndo}</button></div>
    </section></div>}
  </>;
}
