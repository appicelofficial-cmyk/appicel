"use client";
import { useLanguage,LanguageSelector } from "../lib/language-client";
export default function NotFound(){const {t}=useLanguage();return <main className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-6 p-6 text-center"><h1>Appicel · 404</h1><LanguageSelector/><p>{t("ページが見つかりません。")}</p><a href="/" className="rounded-lg bg-white px-5 py-3 text-black">{t("盤面に戻る")}</a></main>;}
