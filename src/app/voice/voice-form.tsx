"use client";

import { Plus, X } from "lucide-react";
import type { VoiceForm, VoiceFormField, VoiceFormValues } from "@/lib/voice-form";
import type { VoiceLanguage } from "./voice-assistant";

const filled = (fields: VoiceFormField[], values: Record<string, string>) => fields.every(({ key, required }) => !required || values[key]?.trim());

/** Whether everything that is needed has been entered. */
export function isFormComplete(form: VoiceForm, values: VoiceFormValues) {
  return filled(form.fields, values.fields) &&
    (!form.columns.length || (values.rows.length > 0 && values.rows.every((row) => filled(form.columns, row))));
}

function Field({ field, id, value, language, onChange }: {
  field: VoiceFormField; id: string; value: string; language: VoiceLanguage; onChange: (value: string) => void;
}) {
  const empty = field.required && !value.trim();
  const suggestions = field.type === "text" && field.options.length > 0;
  return <label className={empty ? "voice-missing" : undefined}>{field.label[language]}
    {field.type === "select"
      ? <select value={value} onChange={(event) => onChange(event.target.value)}>
        {!value && <option value="">{language === "ur" ? "منتخب کریں" : "Choose"}</option>}
        {field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      : <input type={field.type === "date" ? "date" : "text"} inputMode={field.type === "number" ? "decimal" : undefined} value={value}
        list={suggestions ? id : undefined} maxLength={200} onChange={(event) => onChange(event.target.value)} />}
    {suggestions && <datalist id={id}>{field.options.map((option) => <option key={option.value} value={option.value} />)}</datalist>}
  </label>;
}

/** Shows what a command is about to do, so anything missing or misheard can be corrected. */
export function VoiceFormEditor({ form, values, language, onChange }: {
  form: VoiceForm; values: VoiceFormValues; language: VoiceLanguage; onChange: (values: VoiceFormValues) => void;
}) {
  const setRow = (index: number, key: string, value: string) =>
    onChange({ ...values, rows: values.rows.map((row, current) => current === index ? { ...row, [key]: value } : row) });
  const emptyRow = Object.fromEntries(form.columns.map(({ key, type, options }) => [key, type === "select" && key === "unit" ? options[0].value : ""]));
  return <>
    {form.fields.length > 0 && <div className="voice-choice-grid">
      {form.fields.map((field) => <Field key={field.key} id={`voice-form-${field.key}`} field={field} language={language} value={values.fields[field.key] ?? ""}
        onChange={(value) => onChange({ ...values, fields: { ...values.fields, [field.key]: value } })} />)}
    </div>}
    {form.columns.length > 0 && <>
      {values.rows.map((row, index) => <div className="voice-form-row" key={index}>
        {form.columns.map((column) => <Field key={column.key} id={`voice-form-${index}-${column.key}`} field={column} language={language}
          value={row[column.key] ?? ""} onChange={(value) => setRow(index, column.key, value)} />)}
        {values.rows.length > 1 && <button type="button" className="icon-button tiny" aria-label={language === "ur" ? "یہ لائن ہٹائیں" : "Remove this line"}
          onClick={() => onChange({ ...values, rows: values.rows.filter((_, current) => current !== index) })}><X size={15} /></button>}
      </div>)}
      <button type="button" className="button button-outline voice-form-add" onClick={() => onChange({ ...values, rows: [...values.rows, emptyRow] })}>
        <Plus size={15} />{language === "ur" ? "ایک اور" : "Add another"}
      </button>
    </>}
    {form.hint && <p className={form.danger ? "voice-alert" : "voice-intro"}>{form.hint[language]}</p>}
  </>;
}
