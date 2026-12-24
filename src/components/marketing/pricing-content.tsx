"use client";

import { useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AppFooter } from "@/components/layout/app-footer";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { useI18n } from "@/lib/i18n/client";
import { parseLocale } from "@/lib/i18n/locales";
import {
  PRICING_DATE_MODIFIED,
  localizedPricingCards,
  localizedPricingFaq,
  pricingStrings,
} from "@/lib/marketing/pricing";

function jsonLdHtml(data: object) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function PricingContent() {
  const searchParams = useSearchParams();
  const langParam = searchParams.get("lang");
  const { locale, setLocale } = useI18n();
  const s = pricingStrings(locale);
  const cards = localizedPricingCards(locale);
  const faq = localizedPricingFaq(locale);

  // ?lang=fr|en|es|ht mémorise le choix ; sinon cookie klirbuild_locale.
  useEffect(() => {
    const fromUrl = parseLocale(langParam);
    if (fromUrl && fromUrl !== locale) setLocale(fromUrl);
  }, [langParam, locale, setLocale]);
  return (
    <div className="min-h-screen bg-[#F4F6F8] text-[#0A1C31]" lang={locale}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdHtml({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            dateModified: PRICING_DATE_MODIFIED,
            mainEntity: faq.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          }),
        }}
      />
      <header className="border-b border-white/10 bg-[#0A1C31] text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/" className="shrink-0" aria-label={s.homeAria}>
            <span className="rounded-md bg-white px-2 py-1 inline-block">
              <Image src="/klirbuild-logo.png" alt="KlirBuild" width={130} height={40} className="h-8 w-auto" />
            </span>
          </Link>
          <nav className="flex items-center gap-4 text-sm text-white/85 sm:gap-6">
            <Link href="/" className="hover:text-white">{s.navHome}</Link>
            <Link href="/pricing" aria-current="page" className="font-semibold text-white">{s.navPricing}</Link>
            <Link href="/contact" className="hover:text-white">{s.navContact}</Link>
            <Link href="/login" className="hover:text-white">{s.navLogin}</Link>
            <LanguageSwitcher tone="dark" />
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#004F6E]">{s.kicker}</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          {s.title}
        </h1>
        <p className="mt-4 max-w-2xl text-muted-foreground">
          {s.intro(s.trialNote, s.taxNote)}
        </p>

        <div className="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {cards.map((card) => (
            <section
              key={card.id}
              aria-labelledby={`plan-${card.id}`}
              className={`flex flex-col rounded-xl border bg-white p-5 shadow-soft ${
                card.popular ? "border-[#D4AF37] ring-2 ring-[#D4AF37]/40" : "border-border"
              }`}
            >
              {card.popular ? (
                <span className="mb-2 w-fit rounded-full bg-[#D4AF37]/20 px-2 py-0.5 text-xs font-semibold text-[#7a6418]">
                  {s.popular}
                </span>
              ) : null}
              <h2 id={`plan-${card.id}`} className="text-xl font-semibold">{card.name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{card.tagline}</p>
              <p className="mt-4 text-2xl font-semibold">{card.monthly}</p>
              {card.yearly ? <p className="text-sm text-muted-foreground">{card.yearly}</p> : null}
              <ul className="mt-4 space-y-2 text-sm">
                {card.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <span aria-hidden className="text-[#004F6E]">✓</span>
                    <span>{f}</span>
                  </li>
                ))}
                {card.excluded.map((f) => (
                  <li key={f} className="flex gap-2 text-muted-foreground">
                    <span aria-hidden>—</span>
                    <span>{f} : {s.notIncluded}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-5">
                <Link
                  href={card.id === "enterprise" ? "/contact" : "/register"}
                  className="inline-flex h-10 w-full items-center justify-center rounded-md bg-[#004F6E] px-4 text-sm font-medium text-white hover:bg-[#003d56]"
                >
                  {card.id === "enterprise" ? s.requestQuote : s.startTrial}
                </Link>
              </div>
            </section>
          ))}
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          {s.pricesInCad} {s.taxNote}.
        </p>

        <section id="faq" aria-labelledby="faq-title" className="mt-16">
          <h2 id="faq-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {s.faqTitle}
          </h2>
          <div className="mt-6 divide-y divide-border rounded-xl border border-border bg-white">
            {faq.map((item) => (
              <details key={item.q} className="group p-5">
                <summary className="cursor-pointer list-none text-base font-medium">
                  {item.q}
                </summary>
                <p className="mt-3 text-sm text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mt-14 rounded-xl bg-[#004F6E] p-8 text-white">
          <h2 className="text-2xl font-semibold">{s.ctaTitle}</h2>
          <p className="mt-2 text-white/85">{s.ctaBody(s.trialNote)}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/register" className="inline-flex h-11 items-center rounded-md bg-[#D4AF37] px-5 text-sm font-semibold text-[#0A1C31]">
              {s.startTrial}
            </Link>
            <Link href="/contact" className="inline-flex h-11 items-center rounded-md border border-white/40 px-5 text-sm font-semibold">
              {s.bookDemo}
            </Link>
          </div>
        </section>
      </main>
      <AppFooter />
    </div>
  );
}
