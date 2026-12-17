"use client";

import { useEffect, useState } from "react";
import { loadSceneImage } from "@/lib/storage";

export function useStoredImage(id: string | undefined) {
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void loadSceneImage(id).then((url) => {
      if (live && url) setImage({ id, url });
    }).catch(() => {});
    return () => { live = false; };
  }, [id]);

  return image && image.id === id ? image.url : null;
}
