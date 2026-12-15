"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    if (typeof window !== "undefined") {
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (window.navigator as { standalone?: boolean }).standalone === true;
      const savedStatementToken = localStorage.getItem(
        "aqsatak_customer_statement_token"
      );

      if (isStandalone && savedStatementToken) {
        router.replace(`/statement?k=${encodeURIComponent(savedStatementToken)}`);
        return;
      }
    }

    router.replace("/dashboard");
  }, [router]);

  return null;
}