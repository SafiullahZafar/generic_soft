"use client";

import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { request } from "./control/shared";

/** A product's own photo, or its emoji when it has none. */
export function ProductPicture({ image }: { image: string }) {
  if (!image.startsWith("/api/products/") && !image.startsWith("data:image/")) return <>{image}</>;
  // Already small and private to the shop, so the image optimizer has nothing to add.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="product-photo" src={image} alt="" loading="lazy" />;
}

/** Makes a photo from a camera or gallery small enough to load quickly at the counter. */
async function shrinkPhoto(file: File) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error("This file is not a photo that can be opened."); });
  const scale = Math.min(1, 480 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The photo could not be prepared.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

export async function savePhoto(productId: number, photo: string) {
  return (await request<{ image: string }>(`/api/products/${productId}/photo`, "PUT", { photo })).image;
}

/** Lets the user choose a photo. It is only sent when the form is saved. */
export function PhotoField({ image, onChange }: { image: string; onChange: (photo: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  return <div className="photo-field">
    <span className="photo-preview"><ProductPicture image={image} /></span>
    <div>
      <button type="button" className="button button-outline" onClick={() => input.current?.click()}><Camera size={15} />Choose photo</button>
      {problem && <p className="form-error" role="alert">{problem}</p>}
    </div>
    <input ref={input} hidden type="file" accept="image/*" aria-label="Product photo" onChange={(event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      setProblem("");
      shrinkPhoto(file).then(onChange, (error: Error) => setProblem(error.message));
    }} />
  </div>;
}
