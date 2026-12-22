"use client";

import { useState } from "react";

import PageLoading from "@/components/PageLoading";
import envConfig from "@/config/env";

export default function ProfilerPage() {
  const profilerUrl = `${envConfig.apiEndpoint}/profiler/results-index`;
  const [loaded, setLoaded] = useState(false);

  return (
    <div className="bk-page-surface relative h-full w-full overflow-hidden">
      <iframe
        className="w-full h-full border-0"
        src={profilerUrl}
        title="Performance Profiler"
        onError={() => setLoaded(true)}
        onLoad={() => setLoaded(true)}
      />
      {!loaded && (
        <div className="pointer-events-none absolute inset-0">
          <PageLoading />
        </div>
      )}
    </div>
  );
}
