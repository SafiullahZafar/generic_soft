"use client";

import { ShoppingBag } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";

/** The shop's uploaded logo, or the PixoraPOS bag and name when there is none. */
export default function AuthBrand({ name = "PixoraPOS" }: { name?: string }) {
  const [hasLogo, setHasLogo] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/logo", { method: "HEAD" })
      .then((response) => {
        const isImage = response.headers.get("content-type")?.startsWith("image/") ?? false;
        if (active) setHasLogo(response.ok && isImage);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  return (
    <div className="auth-left-top">
      {hasLogo ? (
        <Image className="auth-shop-logo" src="/logo" alt={name} width={220} height={56} unoptimized />
      ) : (
        <>
          <div className="auth-left-logo" aria-hidden="true"><ShoppingBag size={20} strokeWidth={2.5} /></div>
          <span className="auth-left-name">{name}</span>
        </>
      )}
    </div>
  );
}
