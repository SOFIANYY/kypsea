import { useState } from "react";
import { mediaUrl } from "../lib/media.ts";

export function Avatar({ name, uri, size = 40 }: { name: string; uri?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  const src = mediaUrl(uri);
  const showImage = Boolean(src) && !failed;
  const initial = name.trim().charAt(0).toUpperCase() || "?";

  return (
    <span className="avatar" style={{ width: size, height: size }} aria-hidden>
      {showImage ? (
        <img src={src!} alt="" onError={() => setFailed(true)} />
      ) : (
        <svg className="avatar-initial" viewBox="0 0 100 100">
          <text x="50" y="50" textAnchor="middle" dominantBaseline="central">
            {initial}
          </text>
        </svg>
      )}
    </span>
  );
}
