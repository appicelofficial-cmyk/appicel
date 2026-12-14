"use client";

import { useEffect, useRef, useState } from "react";
import {
  FaXTwitter,
  FaInstagram,
  FaFacebook,
  FaTiktok,
  FaTwitch,
  FaYoutube,
  FaLink
} from "react-icons/fa6";
import { SiLine } from "react-icons/si";
import Cropper from "react-easy-crop";
import { POST_TEXT_LIMITS, analyzePostText, validatePostText } from "../lib/post-text";
import { POST_LINK_ERROR, postLinkHref, validatePostLink, validatePostLinks } from "../lib/post-links";
import { Availability, boardCounts, clampBoardPosition, liveCoordinates, observeBoardViewport, parseAvailability } from "../lib/board";
import { cellExpiryTime, isActiveCell } from "../lib/cell-expiry";
import { cellPostingTime, cellPresentation } from "../lib/cell-presentation";
import { startEditorSession } from "../lib/editor-session";
import CellVideo from "./components/CellVideo";
import SiteMenu from "./components/SiteMenu";
import AnnouncementBar from "./components/AnnouncementBar";
import { uploadCellImage, readPostingResponse } from "../lib/image-upload-client";
import { VIDEO_HELP, VIDEO_ACCEPT } from "../lib/video-policy";
import { inspectLocalVideo, uploadPostVideo, type VideoUploadDraft } from "../lib/video-upload-client";
import { supabase } from "../lib/supabase";
import { useLanguage, LanguageSelector, TranslationNotice, PublicText } from "../lib/language-client";

const GRID_SIZE = 32;
const CELL_SIZE = 24;
const GAP_SIZE = 2;

const PLANS = {
  normal_free_1d: {
    label: "リリース記念：通常1日無料",
    priceText: "無料",
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  normal_1d: {
    label: "通常1日",
    priceText: "100円",
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  normal_7d: {
    label: "通常7日",
    priceText: "600円",
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  normal_30d: {
    label: "通常30日",
    priceText: "2,500円",
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  premium_1d: {
    label: "プレミアム1日",
    priceText: "250円",
    descriptionMax: POST_TEXT_LIMITS.premiumBody,
    linkMax: 5,
    imageMax: 5,
  },
  premium_7d: {
    label: "プレミアム7日",
    priceText: "1,500円",
    descriptionMax: POST_TEXT_LIMITS.premiumBody,
    linkMax: 5,
    imageMax: 5,
  },
  premium_30d: {
    label: "プレミアム30日",
    priceText: "6,000円",
    descriptionMax: POST_TEXT_LIMITS.premiumBody,
    linkMax: 5,
    imageMax: 5,
  },
} as const;

const LINK_TYPES = [
  { value: "x", label: "X" },
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "tiktok", label: "TikTok" },
  { value: "twitch", label: "Twitch" },
  { value: "line", label: "LINE" },
  { value: "youtube", label: "YouTube" },
  { value: "other", label: "その他" },
];

export default function Home() {
  const { locale, t, ready: languageReady } = useLanguage();
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [availabilityError, setAvailabilityError] = useState(false);
  const availabilityRequestRef = useRef(0);
  const [checkoutStatus, setCheckoutStatus] = useState<any>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const checkoutBusyRef = useRef(false);
  const checkoutDraftRef = useRef<any>(null);
  const [cells, setCells] = useState<any[]>([]);
  const [selectedCell, setSelectedCell] = useState<any | null>(null);
  const [createCell, setCreateCell] = useState<{ x: number; y: number } | null>(null);

  const [editorState, setEditorState] = useState<{status: string; expires_at?: string}>({status: "waiting"});
  const [choosingAnotherCell, setChoosingAnotherCell] = useState(false);
  const editingSlotId = createCell && !choosingAnotherCell ? availability?.slots?.find(s => s.x === createCell.x && s.y === createCell.y)?.slot_id : undefined;
  useEffect(() => {
    setEditorState({status:"waiting"});
    if (!editingSlotId) return;
    return startEditorSession(editingSlotId, crypto.randomUUID(), {
      visible: () => document.visibilityState === "visible", now: () => performance.now(),
      initialize: async () => { const r = await fetch("/api/checkout-owner",{method:"POST"}); if(!r.ok) throw new Error(); },
      send: async body => { const r = await fetch("/api/edit-cell", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),keepalive:true}); if(!r.ok) throw new Error(); return r.json(); },
      update: setEditorState,
      every: tick => {
        const timer = setInterval(tick, 1000);
        document.addEventListener("visibilitychange", tick);
        return () => { clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
      },
    });
  }, [editingSlotId]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoError, setVideoError] = useState("");
  const [videoProgress, setVideoProgress] = useState("");
  const [videoChecking, setVideoChecking] = useState(false);
  const videoDraftRef = useRef<VideoUploadDraft | null>(null);
  const videoSelectionRef = useRef(0);
  function clearVideo() {
    videoSelectionRef.current++;
    if (videoDraftRef.current) videoDraftRef.current.cancelled = true;
    setVideoProgress("");
    setVideoFile(null); setVideoError(""); setVideoChecking(false); videoDraftRef.current = null;
  }
  async function selectVideo(file: File | undefined) {
    if (!file) return;
    const version = ++videoSelectionRef.current;
    setVideoChecking(true); setVideoError(""); setVideoProgress("");
    try {
      await inspectLocalVideo(file);
      if (version !== videoSelectionRef.current) return;
      setVideoFile(file); videoDraftRef.current = { file, requestId: crypto.randomUUID() };
    } catch (e) { if (version === videoSelectionRef.current) setVideoError(e instanceof Error ? e.message : "動画を確認できません。"); }
    finally { if (version === videoSelectionRef.current) setVideoChecking(false); }
  }
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [linkType, setLinkType] = useState("other");
  const [linkUrl, setLinkUrl] = useState("");
  const [links, setLinks] = useState([
    {
      link_type: "other",
      link_url: "",
    },
  ]);

  const [selectedCellLinks, setSelectedCellLinks] = useState<any[]>([]);
  const [description, setDescription] = useState("");
  const [selectedPlanId, setSelectedPlanId] = useState("normal_free_1d");
  const [commentsDisabled, setCommentsDisabled] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");

  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const [selectedCellImages, setSelectedCellImages] = useState<any[]>([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [slidePosition, setSlidePosition] = useState(1);
  const [imageDragOffset, setImageDragOffset] = useState(0);
  const [isImageDragging, setIsImageDragging] = useState(false);
  const [isSlideAnimating, setIsSlideAnimating] = useState(false);
  const [isImageNavVisible, setIsImageNavVisible] = useState(false);
  const [detailImageZoom, setDetailImageZoom] = useState(1);
  const [isSavingCell, setIsSavingCell] = useState(false);
  const savingCellRef = useRef(false);
  const [detailImagePan, setDetailImagePan] = useState({ x: 0, y: 0 });

  const detailImageAreaRef = useRef<HTMLDivElement | null>(null);

  const detailImagePanRef = useRef({
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    isPanning: false,
  });
  const detailImagePinchRef = useRef({
    distance: 0,
    zoom: 1,
  });

  const imageDragRef = useRef({
    startX: 0,
    isDragging: false,
    moved: false,
  });
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);

  const [comments, setComments] = useState<any[]>([]);
  const [commentAuthor, setCommentAuthor] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [isCommentSubmitting, setIsCommentSubmitting] = useState(false);
  const commentSubmittingRef = useRef(false);

  const [pvRanking, setPvRanking] = useState<any[]>([]);
  const pvRequestRef = useRef(0);

  const [nowTime, setNowTime] = useState(Date.now());

  const [cellNotice, setCellNotice] = useState("");
  const [cellNoticeCell, setCellNoticeCell] = useState<any | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const [scale, setScale] = useState(1);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [boardReady, setBoardReady] = useState(false);
  const [oneHandMode, setOneHandMode] = useState(false);
  const [oneHandSort, setOneHandSort] = useState<"newest"|"pv">("newest");
  const [mobileViewport, setMobileViewport] = useState(false);
  const oneHandActive = oneHandMode && mobileViewport;
  const boardFittedRef = useRef(false);
  const modeScrollRef = useRef({ board: 0, oneHand: 0 });
  const pendingScrollRef = useRef<number | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const dragRef = useRef({
    active: false,
    pointerId: -1,
    suppressClickUntil: 0,
    isDragging: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  const pinchRef = useRef({
    active: false,
    distance: 0,
    scale: 1,
  });

  const boardSize = GRID_SIZE * CELL_SIZE + (GRID_SIZE - 1) * GAP_SIZE;

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 767px)");
    const update = () => setMobileViewport(mobile.matches);
    update();
    mobile.addEventListener("change", update);
    try {
      setOneHandMode(localStorage.getItem("appicel_one_hand_mode") === "1");
      if(localStorage.getItem("appicel_one_hand_sort")==="pv")setOneHandSort("pv");
    } catch {}
    return () => mobile.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (pendingScrollRef.current === null) return;
    const top = pendingScrollRef.current;
    pendingScrollRef.current = null;
    const frame = requestAnimationFrame(() => window.scrollTo({ top, behavior: "instant" }));
    return () => cancelAnimationFrame(frame);
  }, [oneHandActive]);

  function toggleOneHandMode() {
    modeScrollRef.current[oneHandActive ? "oneHand" : "board"] = window.scrollY;
    pendingScrollRef.current = modeScrollRef.current[oneHandActive ? "board" : "oneHand"];
    dragRef.current.active = false;
    dragRef.current.isDragging = false;
    dragRef.current.suppressClickUntil = 0;
    pinchRef.current.active = false;
    const next = !oneHandActive;
    setOneHandMode(next);
    try { localStorage.setItem("appicel_one_hand_mode", next ? "1" : "0"); } catch {}
  }

  function changeOneHandSort(sort:"newest"|"pv") {
    setOneHandSort(sort);
    modeScrollRef.current.oneHand=0;
    window.scrollTo({top:0,behavior:"instant"});
    try{localStorage.setItem("appicel_one_hand_sort",sort);}catch{}
  }

  function LinkIcon(type: string) {
    switch (type) {
      case "x":
        return <FaXTwitter size={28} color="#ffffff" />;

      case "instagram":
        return <FaInstagram size={28} color="#E4405F" />;

      case "facebook":
        return <FaFacebook size={28} color="#1877F2" />;

      case "tiktok":
        return <FaTiktok size={28} color="#25F4EE" />;

      case "twitch":
        return <FaTwitch size={28} color="#9146FF" />;

      case "line":
        return <SiLine size={28} color="#06C755" />;

      case "youtube":
        return <FaYoutube size={28} color="#FF0000" />;

      default:
        return <FaLink size={28} color="#d4d4d8" />;
    }
  }

  function showCellNotice(cell: any) {
    if (!isActiveCell(cell)) return;
    const name = cell.author?.trim() || "名無し";

    setCellNotice(
      `${name}さんが（${cell.x}.${cell.y}）のセルを埋めました！`
    );

    setCellNoticeCell(cell);

    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
    }

    noticeTimerRef.current = setTimeout(() => {
      setCellNotice("");
      setCellNoticeCell(null);
    }, 5000);
  }

  useEffect(() => {
    fetchCells();
    fetchPvRanking();

    const cellsChannel = supabase
      .channel("cells")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cells" },
        (payload: any) => {
          fetchCells();
          fetchPvRanking();

          if (payload.eventType === "INSERT") {
            showCellNotice(payload.new);
          }
        }
      )
      .subscribe();

    const viewsChannel = supabase
      .channel("cell_views")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cell_views" },
        () => {
          fetchPvRanking();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(cellsChannel);
      supabase.removeChannel(viewsChannel);
    };
  }, []);

  useEffect(() => {
    if (oneHandActive) return;
    const container = containerRef.current;
    if (!container) return;
    return observeBoardViewport(container, boardSize, view => {
      if (!boardFittedRef.current) {
        scaleRef.current = view.scale;
        setScale(view.scale);
        setPosition(view.position);
        boardFittedRef.current = true;
      } else {
        setPosition(p => clampBoardPosition(p.x, p.y, scaleRef.current,
          container.clientWidth, container.clientHeight, boardSize));
      }
      setBoardReady(true);
    }, () => setPosition(p => clampBoardPosition(p.x, p.y, scaleRef.current,
      container.clientWidth, container.clientHeight, boardSize)));
  }, [oneHandActive]);

  useEffect(() => {
    setActiveImageIndex(0);
    setSlidePosition(1);
    setImageDragOffset(0);
    setIsSlideAnimating(false);
    setDetailImageZoom(1);
    
    if (!selectedCell?.id) {
      setComments([]);
      setSelectedCellLinks([]);
      setSelectedCellImages([]);
      return;
    }

    fetchComments(selectedCell.id);
    fetchCellLinks(selectedCell.id);
    fetchCellImages(selectedCell.id);
  }, [selectedCell?.id]);
  
  useEffect(() => {
    const refresh = () => { setNowTime(Date.now()); if (document.visibilityState === "visible") { fetchCells(); fetchPvRanking(); refreshCheckout(); } };
    const refreshTimer = setInterval(refresh, 15000);
    const clockTimer = setInterval(() => setNowTime(Date.now()), 1000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    refreshCheckout();
    return () => {
      clearInterval(refreshTimer); clearInterval(clockTimer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  useEffect(() => {
    if (!languageReady) return;
    const params = new URLSearchParams(window.location.search);
    const payment = params.get("payment");
    const sessionId = params.get("session_id");

    if (payment === "cancel") {
      alert(t("決済がキャンセルされました。投稿はまだ完了していません。"));
      window.history.replaceState({}, "", window.location.pathname);
      return;
    }

    if (payment !== "success" || !sessionId) return;

    let cancelled = false;

    async function checkPaymentResult(attempt = 1) {
      try {
        const response = await fetch(
          `/api/payment-result?session_id=${encodeURIComponent(sessionId || "")}`
        );

        const result = await response.json();

        if (cancelled) return;

        fetchCells();
        fetchPvRanking();

        if (result.status === "paid") {
          alert(t("決済が完了しました。セルを反映しました。"));
          window.history.replaceState({}, "", window.location.pathname);
          return;
        }

        if (result.status === "cell_taken_refunded") {
          alert(
            t("決済中にそのセルが埋まったため、投稿は反映されませんでした。決済は自動返金されています。")
          );
          window.history.replaceState({}, "", window.location.pathname);
          return;
        }

        if (result.status === "refund_failed") {
          alert(
            t("決済中にそのセルが埋まりましたが、自動返金に失敗しました。管理者確認が必要です。")
          );
          window.history.replaceState({}, "", window.location.pathname);
          return;
        }

        if (attempt < 8) {
          setTimeout(() => {
            checkPaymentResult(attempt + 1);
          }, 1500);
          return;
        }

        alert(
          t("決済は完了しました。セル反映に少し時間がかかっている可能性があります。ページを更新して確認してください。")
        );
        window.history.replaceState({}, "", window.location.pathname);
      } catch (error) {
        console.error(error);

        if (attempt < 8) {
          setTimeout(() => {
            checkPaymentResult(attempt + 1);
          }, 1500);
          return;
        }

        alert(t("決済結果の確認に失敗しました。ページを更新して確認してください。"));
        window.history.replaceState({}, "", window.location.pathname);
      }
    }

    checkPaymentResult();

    return () => {
      cancelled = true;
    };
  }, [languageReady]);
  
  function clampPosition(nextX: number, nextY: number, nextScale = scale) {
    if (!containerRef.current) return { x: nextX, y: nextY };
    return clampBoardPosition(nextX, nextY, nextScale, containerRef.current.clientWidth,
      containerRef.current.clientHeight, boardSize);
  }

  async function fetchCells() {
    const sequence = ++availabilityRequestRef.current;
    try {
      const [posts, response] = await Promise.all([
        supabase.from("cells").select("*").gt("expires_at", new Date().toISOString()), fetch("/api/board-availability", { cache: "no-store" }),
      ]);
      if (!response.ok) throw new Error();
      const snapshot = parseAvailability(await response.json(), Date.now());
      if (sequence !== availabilityRequestRef.current) return;
      setAvailability(snapshot); setAvailabilityError(false);
      if (!posts.error && posts.data) setCells(posts.data);
    } catch {
      if (sequence === availabilityRequestRef.current) setAvailabilityError(true);
    }
  }

  useEffect(() => {
    if (selectedCell && !isActiveCell(selectedCell, counts?.dbNow || nowTime)) {
      setSelectedCell(null); setComments([]); setSelectedCellLinks([]);
      setSelectedCellImages([]); setCommentAuthor(""); setCommentBody("");
    }
  }, [nowTime, selectedCell]);

  async function refreshCheckout(action: "cancel" | "resume" | null = null) {
    if (checkoutBusyRef.current) return;
    checkoutBusyRef.current = true; setCheckoutBusy(true);
    try {
      const response = await fetch("/api/checkout-status", {
        method: action ? "POST" : "GET", cache: "no-store",
        ...(action ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "決済状況を確認できません。");
      setCheckoutStatus(result);
      if (["paid", "cell_taken_refunded", "expired"].includes(result.status)) {
        checkoutDraftRef.current = null;
      }
      if (action) fetchCells();
      if (action === "resume" && result.status === "open" && result.url) window.location.href = result.url;
      if (action === "cancel" && ["open", "processing", "recovering"].includes(result.status)) {
        alert(t("まだ解除できません。Stripeの決済状態を確認してから再度お試しください。"));
      }
    } catch (error: any) {
      setCheckoutStatus({ status: "error" });
      if (action) alert(t(error.message));
    }
    finally { checkoutBusyRef.current = false; setCheckoutBusy(false); }
  }

  function parseExpiresAt(expiresAt: string) {
    return cellExpiryTime(expiresAt);
  }
  
  function formatRemaining(expiresAt: string | null) {
    if (!expiresAt) return "期限なし";

    const diff = parseExpiresAt(expiresAt) - nowTime;

    if (diff <= 0) return "期限切れ";

    const totalSeconds = Math.floor(diff / 1000);

    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
  
    return t("{days}日 {hours}時間 {minutes}分 {seconds}秒", { days, hours, minutes, seconds: String(seconds).padStart(2, "0") });
  }

  async function fetchPvRanking() {
    const sequence=++pvRequestRef.current,end=Date.now();
    const since = new Date(end - 24 * 60 * 60 * 1000).toISOString();
    const data:any[]=[];
    // Read the whole window, including views after PostgREST's first 1,000 rows.
    for(let offset=0;;offset+=1000){
      const page=await supabase.from("cell_views").select("cell_id, cells(id,expires_at)")
        .gte("created_at",since).lte("created_at",new Date(end).toISOString())
        .order("created_at",{ascending:true}).order("cell_id",{ascending:true}).range(offset,offset+999);
      if(sequence!==pvRequestRef.current)return;
      if(page.error||!page.data)return;
      data.push(...page.data);
      if(page.data.length<1000)break;
    }

    const map: any = {};

    data?.forEach((view: any) => {
      const cell = view.cells;
      if (!isActiveCell(cell)) return;

      if (!map[view.cell_id]) {
        map[view.cell_id] = {
          cell,
          count: 0,
        };
      }

      map[view.cell_id].count += 1;
    });

    const ranking = Object.values(map)
      .sort((a: any, b: any) => b.count - a.count);

    setPvRanking(ranking);
  }

  async function fetchComments(cellId: string) {
    const { data } = await supabase
      .from("comments")
      .select("*")
      .eq("cell_id", cellId)
      .order("created_at", { ascending: true })
      .limit(100);

    setComments(data || []);
  }
  
  async function fetchCellLinks(cellId: string) {
    const { data } = await supabase
      .from("cell_links")
      .select("*")
      .eq("cell_id", cellId)
      .order("sort_order", { ascending: true });

    setSelectedCellLinks(data || []);
  }

  async function fetchCellImages(cellId: string) {
    const { data } = await supabase
      .from("cell_images")
      .select("*")
      .eq("cell_id", cellId)
      .order("sort_order", { ascending: true });

    setSelectedCellImages(data || []);
  }
  
  function getDetailSlides() {
    if (!selectedCell) return [];

    const images = selectedCellImages.length > 0
      ? selectedCellImages
      : selectedCell.image_url
        ? [{
            image_url: selectedCell.image_url,
            original_image_url: selectedCell.original_image_url || selectedCell.image_url,
          }]
        : [];
    const slides = images.map((image) => ({ kind: "image" as const, image }));
    return selectedCell.is_premium && selectedCell.has_video
      ? [{ kind: "video" as const }, ...slides]
      : slides;
  }

  function getLoopSlides() {
    const images = getDetailSlides();

    if (images.length <= 1) {
      return images;
    }

    return [
      images[images.length - 1],
      ...images,
      images[0],
    ];
  }
  
  function resetDetailImageZoom() {
    setDetailImageZoom(1);
    resetDetailImagePan();
  }

  function clampDetailZoom(nextZoom: number) {
    return Math.min(Math.max(nextZoom, 1), 4);
  }

  function clampDetailPan(nextX: number, nextY: number, zoom = detailImageZoom) {
    if (!detailImageAreaRef.current || zoom <= 1) {
      return { x: 0, y: 0 };
    }

    const rect = detailImageAreaRef.current.getBoundingClientRect();

    const maxX = (rect.width * (zoom - 1)) / 2;
    const maxY = (rect.height * (zoom - 1)) / 2;

    return {
      x: Math.min(Math.max(nextX, -maxX), maxX),
      y: Math.min(Math.max(nextY, -maxY), maxY),
    };
  }

  function resetDetailImagePan() {
    setDetailImagePan({ x: 0, y: 0 });
  }
  
  function getDetailTouchDistance(touches: React.TouchList) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function handleDetailImageWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (getDetailSlides().length === 0) return;

    e.preventDefault();

    const nextZoom = clampDetailZoom(
      detailImageZoom - e.deltaY * 0.001
    );

    setDetailImageZoom(nextZoom);

    if (nextZoom <= 1) {
      resetDetailImagePan();
    } else {
      setDetailImagePan((prev) =>
       clampDetailPan(prev.x, prev.y, nextZoom)
      );
    }

    setIsImageNavVisible(true);
  }

  function handleDetailImageTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 2) return;

    imageDragRef.current.isDragging = false;
    setIsImageDragging(false);
    setImageDragOffset(0);

    detailImagePinchRef.current = {
      distance: getDetailTouchDistance(e.touches),
      zoom: detailImageZoom,
    };

    setIsImageNavVisible(true);
  }

  function handleDetailImageTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 2) return;

    e.preventDefault();

    const distance = getDetailTouchDistance(e.touches);

    const nextZoom = clampDetailZoom(
      (distance / detailImagePinchRef.current.distance) *
        detailImagePinchRef.current.zoom
    );

    setDetailImageZoom(nextZoom);

    if (nextZoom <= 1) {
      resetDetailImagePan();
    } else {
      setDetailImagePan((prev) =>
        clampDetailPan(prev.x, prev.y, nextZoom)
      );
    }
  }
  
  function showPrevImage() {
    const images = getDetailSlides();

    if (images.length <= 1) return;

    resetDetailImageZoom();
    setIsSlideAnimating(true);
    setSlidePosition((prev) => prev - 1);
    setActiveImageIndex((prev) =>
      prev === 0 ? images.length - 1 : prev - 1
    );

    setImageDragOffset(0);
    setIsImageNavVisible(true);
  }

  function showNextImage() {
    const images = getDetailSlides();

    if (images.length <= 1) return;

    resetDetailImageZoom();
    setIsSlideAnimating(true);
    setSlidePosition((prev) => prev + 1);
    setActiveImageIndex((prev) =>
      prev === images.length - 1 ? 0 : prev + 1
    );

    setImageDragOffset(0);
    setIsImageNavVisible(true);
  }

  function handleSlideTransitionEnd() {
    const images = getDetailSlides();

    if (images.length <= 1) return;

    if (slidePosition === images.length + 1) {
      setIsSlideAnimating(false);
      setSlidePosition(1);
    }

    if (slidePosition === 0) {
      setIsSlideAnimating(false);
      setSlidePosition(images.length);
    }
  }

  function handleImagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;

    if (target.closest("button")) return;

    if (detailImageZoom > 1) {
      detailImagePanRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        lastX: detailImagePan.x,
        lastY: detailImagePan.y,
        isPanning: true,
      };

      setIsImageNavVisible(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    imageDragRef.current = {
      startX: e.clientX,
      isDragging: true,
      moved: false,
    };

    setIsImageDragging(true);
    setIsSlideAnimating(false);
    setImageDragOffset(0);

    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handleImagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (detailImagePanRef.current.isPanning) {
      e.preventDefault();

      const dx = e.clientX - detailImagePanRef.current.startX;
      const dy = e.clientY - detailImagePanRef.current.startY;

      const nextPan = clampDetailPan(
        detailImagePanRef.current.lastX + dx,
        detailImagePanRef.current.lastY + dy
      );

      setDetailImagePan(nextPan);
      return;
    }

    if (!imageDragRef.current.isDragging) return;

    const dx = e.clientX - imageDragRef.current.startX;

    if (Math.abs(dx) > 5) {
      imageDragRef.current.moved = true;
    }

    setImageDragOffset(dx);
  }

  function handleImagePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (detailImagePanRef.current.isPanning) {
      detailImagePanRef.current.isPanning = false;

      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}

      return;
    }
    
    if (!imageDragRef.current.isDragging) return;

    const dx = e.clientX - imageDragRef.current.startX;
    const moved = imageDragRef.current.moved;

    imageDragRef.current.isDragging = false;
    setIsImageDragging(false);
    setImageDragOffset(0);

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    if (Math.abs(dx) > 70) {
      if (dx < 0) {
        showNextImage();
      } else {
        showPrevImage();
      }

      return;
    }

    setIsSlideAnimating(true);
    setSlidePosition(activeImageIndex + 1);

    if (!moved) {
      setIsImageNavVisible((prev) => !prev);
    }
  }
  
  function updateLink(index: number, key: "link_type" | "link_url", value: string) {
    setLinks((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        [key]: value,
      };
      return next;
    });
  }

  function addLinkInput() {
    const currentPlan = PLANS[selectedPlanId as keyof typeof PLANS];

    if (selectedPlanId !== "normal_free_1d") {
    alert(t("有料プランはStripe決済実装後に利用できます"));
    return;
  }

  if (imageFiles.length === 0 || !imagePreviews[0] || !croppedAreaPixels) {
    alert(t("画像を選択してください"));
    return;
  }

  if (imageFiles.length > currentPlan.imageMax) {
    alert(t(`画像は最大${currentPlan.imageMax}枚までです`));
    return;
  }

    setLinks((prev) => [
      ...prev,
      {
        link_type: "other",
        link_url: "",
      },
    ]);
  }

  function removeLinkInput(index: number) {
    setLinks((prev) => {
      if (prev.length <= 1) {
        return [
          {
            link_type: "other",
            link_url: "",
          },
        ];
      }

      return prev.filter((_, i) => i !== index);
    });
  }

  function getViewerId() {
  let viewerId = localStorage.getItem("appicel_viewer_id");

  if (!viewerId) {
    viewerId = crypto.randomUUID();
    localStorage.setItem("appicel_viewer_id", viewerId);
  }

    return viewerId;
  }
  
  async function recordView(cellId: string) {
    try {
      const response = await fetch("/api/record-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cellId: String(cellId), viewerId: getViewerId() }),
      });
      if (!response.ok) {
        console.error("PV recording failed:", response.status);
        return;
      }
      const result = await response.json();
      if (result.recorded) await fetchPvRanking();
    } catch {
      console.error("PV recording failed");
    }
  }

  async function userDeleteCell(cell: any) {
    const inputPassword = window.prompt(t("削除用パスワードを入力してください"));

    if (!inputPassword) return;

    const ok = window.confirm(
      t(`本当に（${cell.x},${cell.y}）のセルを削除しますか？`)
    );

    if (!ok) return;

    const response = await fetch("/api/user-delete-cell", {
      method: "POST",
      headers: {
      "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cellId: cell.id,
        deletePassword: inputPassword,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      alert(t(result.error || "削除できませんでした"));
      return;
    }

    setSelectedCell(null);
    setComments([]);
    fetchCells();
    fetchPvRanking();

   alert(t("セルを削除しました"));
  }

  async function openCell(cell: any) {
    if (!isActiveCell(cell)) return;
    setSelectedCell(cell);
    recordView(cell.id);
  }

  async function saveComment() {
    if (!isActiveCell(selectedCell) || commentSubmittingRef.current) return;
    if (selectedCell.comments_enabled === false) {
      alert(t("このセルはコメント欄がオフです"));
      return;
    }
    if (!commentBody.trim()) {
      alert(t("本文を入力してください"));
      return;
    }
    if (comments.length >= 100) {
      alert(t("コメントは最大100件までです"));
      return;
    }
    commentSubmittingRef.current = true;
    setIsCommentSubmitting(true);
    try {
      const response = await fetch("/api/create-comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cellId: String(selectedCell.id), viewerId: getViewerId(),
          author: commentAuthor, body: commentBody,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        alert(t(result.error || "投稿に失敗しました。時間をおいてお試しください。"));
        return;
      }
      setCommentAuthor("");
      setCommentBody("");
      await fetchComments(selectedCell.id);
    } catch {
      alert(t("通信に失敗しました。接続を確認して再度お試しください。"));
    } finally {
      commentSubmittingRef.current = false;
      setIsCommentSubmitting(false);
    }
  }

  function getCell(x: number, y: number) {
    return activeCellsByCoordinate.get(`${x},${y}`);
  }

  async function handleCellClick(x: number, y: number) {
    if (dragRef.current.isDragging || Date.now() < dragRef.current.suppressClickUntil) return;
    if (!availability || availabilityError) { alert(t("空き状況を確認できません。再読み込みしてください。")); return; }
    if (activeHolds.some(h => h.x === x && h.y === y)) { alert(t("決済手続き中です。")); return; }

    const existing = getCell(x, y);

    if (existing) {
      openCell(existing);
      return;
    }
    if (usedCoordinates.has(`${x},${y}`)) { alert(t("投稿情報を読み込み中です。少し待ってから再確認してください。")); return; }

    setChoosingAnotherCell(false);
    setCreateCell({ x, y });
  }

  async function saveCell() {
    if (!createCell) return;
    if (savingCellRef.current || videoChecking) return;
    savingCellRef.current = true;

    let keepLoading = false;
    setIsSavingCell(true);

    try {
      const currentPlan = PLANS[selectedPlanId as keyof typeof PLANS];
      const isFreePlan = selectedPlanId === "normal_free_1d";

      const checkedText = validatePostText({title,author,description},selectedPlanId.startsWith("premium_"));
      if (!checkedText.ok) { alert(t(checkedText.error)); return; }
      const {title:finalTitle,author:finalAuthor,description:finalDescription} = checkedText.values;

      if (imageFiles.length === 0 || !imagePreviews[0] || !croppedAreaPixels) {
        alert(t("画像を選択してください"));
        return;
      }

      if (imageFiles.length > currentPlan.imageMax) {
        alert(t(`画像は最大${currentPlan.imageMax}枚までです`));
        return;
      }

      const checkedLinks = validatePostLinks(links);
      if (!checkedLinks.ok) {
        alert(t(checkedLinks.error));
        return;
      }

      const ownerResponse = await fetch("/api/checkout-owner", { method: "POST" });
      if (!ownerResponse.ok || !editingSlotId) { alert(t("編集の準備を確認できません。再度お試しください。")); return; }
      if (!isFreePlan) {
        if (checkoutDraftRef.current && (checkoutDraftRef.current.x !== createCell.x || checkoutDraftRef.current.y !== createCell.y)) {
          alert(t("前の決済を確認・キャンセルしてから別のセルを選択してください。"));
          await refreshCheckout(); return;
        }
      }
      let videoId: string | undefined;
      if (videoFile && selectedPlanId.startsWith("premium_") && !checkoutDraftRef.current) {
        try {
          videoDraftRef.current ||= { file: videoFile, requestId: crypto.randomUUID() };
          videoId = await uploadPostVideo(videoDraftRef.current, selectedPlanId, setVideoProgress);
        } catch (e) { setVideoProgress(""); setVideoError(e instanceof Error ? e.message : "動画を送信できません。"); return; }
      }
      const requestBody = !isFreePlan && checkoutDraftRef.current ? checkoutDraftRef.current : await (async () => {
        const uploadedImages: any[] = [];

        const firstFile = imageFiles[0];
        const firstPreview = imagePreviews[0];

        const originalImageUrlState =
          await uploadCellImage(
            firstFile,
            `original-${firstFile.name}`
          );

        const croppedBlob =
          await getCroppedImage(
            firstPreview,
            croppedAreaPixels
          );

        const imageUrl =
          await uploadCellImage(
            croppedBlob,
            "cropped.jpg"
          );

        uploadedImages.push({
          image_url: imageUrl,
          original_image_url:
            originalImageUrlState,
          sort_order: 0,
        });

        for (
          let i = 1;
          i < imageFiles.length;
          i++
        ) {
          const file =
            imageFiles[i];

          const publicUrl =
            await uploadCellImage(
              file,
              `original-${i}-${file.name}`
            );

          uploadedImages.push({
            image_url: publicUrl,
            original_image_url:
              publicUrl,
            sort_order: i,
          });
        }

        const requestBody = {
          locale,
          videoId,
          slotId: editingSlotId,
          x: createCell.x,
          y: createCell.y,
          title: finalTitle,
          author: finalAuthor,
          description: finalDescription,
          link_type: checkedLinks.links[0]?.link_type || "other",
          link_url: checkedLinks.links[0]?.link_url || "",
          image_url: uploadedImages[0].image_url,
          original_image_url: uploadedImages[0].original_image_url,
          images: uploadedImages,
          deletePassword: deletePassword.trim(),
          planId: selectedPlanId,
          viewerId: getViewerId(),
          commentsDisabled,
          checkoutAttemptId: crypto.randomUUID(),
          links: checkedLinks.links,
        };



        return requestBody;
      })();
      if (!isFreePlan) checkoutDraftRef.current = requestBody;

      const response = await fetch(
        isFreePlan
          ? "/api/create-cell"
          : "/api/create-checkout-session",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(requestBody),
        }
      );

      const result = await readPostingResponse(response, "投稿処理に失敗しました");

      if (!response.ok) {
        alert(t(result.error || "投稿に失敗しました"));
        if (response.status === 409 && (result.code === "editing_conflict" || result.code === "cell_busy")) {
          checkoutDraftRef.current = null;
          setChoosingAnotherCell(true);
        }
        if (result.code === "video_conflict") {
          checkoutDraftRef.current = null;
          videoDraftRef.current = videoFile ? {file:videoFile,requestId:crypto.randomUUID()} : null;
          setVideoError(result.error || "投稿処理に失敗しました");
        }
        if (response.status === 400) checkoutDraftRef.current = null;
        await refreshCheckout(); fetchCells();
        return;
      }

      if (!isFreePlan) {
        if (result.status) {
          await refreshCheckout(); fetchCells();
          if (result.status === "paid") { setCreateCell(null); alert(t("決済が完了し、投稿が反映されました。")); }
          return;
        }
        if (!result.url) {
          alert(t("決済ページを開けませんでした"));
          return;
        }

        keepLoading = true;
        window.location.href = result.url;
        return;
      }

      setCreateCell(null);
      clearVideo();
      setTitle("");
      setAuthor("");
      setLinkType("other");
      setLinkUrl("");
      setDescription("");
      setDeletePassword("");
      setSelectedPlanId("normal_free_1d");
      setCommentsDisabled(false);
      setImageFiles([]);
      setImagePreviews([]);
      setLinks([
        {
          link_type: "other",
          link_url: "",
        },
      ]);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
      setCroppedAreaPixels(null);

      fetchCells();
      fetchPvRanking();
    } catch (error: any) {
      console.error(error);
      alert(t(error.message || "投稿処理に失敗しました"));
      await refreshCheckout(); fetchCells();
    } finally {
      if (!keepLoading) {
        savingCellRef.current = false;
        setIsSavingCell(false);
      }
    }
  }

  function handleWheel(e: React.WheelEvent) {
    e.preventDefault();

    const nextScale = Math.min(Math.max(scale - e.deltaY * 0.001, 0.25), 4);
    const fixed = clampPosition(position.x, position.y, nextScale);

    setScale(nextScale);
    setPosition(fixed);
  }

  function handlePointerDown(e: React.PointerEvent) {
    // Touch has its own continuous pan/pinch lifecycle below. Do not let the
    // browser's implicit cell capture compete with the board's mouse capture.
    if (e.pointerType === "touch") return;
    if (e.button !== 0 || pinchRef.current.active) return;
    dragRef.current = { active: true, pointerId: e.pointerId, isDragging: false,
      suppressClickUntil: 0, startX: e.clientX, startY: e.clientY, lastX: position.x, lastY: position.y };
  }
  function handlePointerMove(e: React.PointerEvent) {
    if (e.pointerType === "touch") return;
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId || pinchRef.current.active) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      drag.isDragging = true;
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (drag.isDragging) setPosition(clampPosition(drag.lastX + dx, drag.lastY + dy));
  }
  function endBoardPointer(e: React.PointerEvent) {
    if (e.pointerType === "touch") return;
    // lostpointercapture bubbles from cells when capture transfers to the board.
    if (e.type === "lostpointercapture" && e.target !== e.currentTarget) return;
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId) return;
    if (drag.isDragging || e.type === "pointercancel") drag.suppressClickUntil = Date.now() + 300;
    drag.active = false; drag.isDragging = false; drag.pointerId = -1;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }

  function getTouchDistance(touches: React.TouchList) {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      dragRef.current = { active: true, pointerId: -1, isDragging: false,
        suppressClickUntil: dragRef.current.suppressClickUntil,
        startX: touch.clientX, startY: touch.clientY, lastX: position.x, lastY: position.y };
    }
    if (e.touches.length === 2) {
      pinchRef.current.active = true;
      dragRef.current.active = false;
      dragRef.current.isDragging = false;
      dragRef.current.suppressClickUntil = Date.now() + 300;
      pinchRef.current.distance = getTouchDistance(e.touches);
      pinchRef.current.scale = scale;
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 1 && !pinchRef.current.active) {
      const drag = dragRef.current;
      if (!drag.active) return;
      const dx = e.touches[0].clientX - drag.startX;
      const dy = e.touches[0].clientY - drag.startY;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.isDragging = true;
      if (drag.isDragging) setPosition(clampPosition(drag.lastX + dx, drag.lastY + dy));
    }
    if (e.touches.length === 2) {
      // touch-action:none owns this surface; React's touch listeners can be
      // passive, so preventDefault here cannot reliably control browser scrolling.
      const distance = getTouchDistance(e.touches);
      const nextScale = Math.min(
        Math.max((distance / pinchRef.current.distance) * pinchRef.current.scale, 0.25),
        4
      );

      const fixed = clampPosition(position.x, position.y, nextScale);

      setScale(nextScale);
      setPosition(fixed);
    }
  }

  function endBoardTouch(e: React.TouchEvent) {
    const moved = pinchRef.current.active || dragRef.current.isDragging;
    pinchRef.current.active = false;
    dragRef.current.active = false; dragRef.current.isDragging = false;
    if (moved) dragRef.current.suppressClickUntil = Date.now() + 300;
    if (e.type !== "touchcancel" && e.touches.length === 1) {
      // A pinch ending with one finger still down becomes a fresh pan from the
      // current view. No lift-and-retouch and no jump back to the pre-pinch view.
      const touch = e.touches[0];
      dragRef.current.active = true;
      dragRef.current.startX = touch.clientX;
      dragRef.current.startY = touch.clientY;
      dragRef.current.lastX = position.x;
      dragRef.current.lastY = position.y;
    }
  }
  const postText = analyzePostText({title,author,description},selectedPlanId.startsWith("premium_"));
  const counts = availability ? boardCounts(availability, nowTime) : null;
  const activeHolds = availability && counts ? liveCoordinates(availability.holds, counts.dbNow) : [];
  const activeEditors = availability && counts ? liveCoordinates(availability.editors || [], counts.dbNow) : [];
  const editingCoordinates = new Set(activeEditors.map(e => e.x + "," + e.y));
  const ownEditing = editorState.status === "editing" && Date.parse(editorState.expires_at || "") > (counts?.dbNow || nowTime);
  const heldCoordinates = new Set(activeHolds.map(h => `${h.x},${h.y}`));
  const usedCoordinates = new Set(availability && counts ? liveCoordinates(availability.cells, counts.dbNow).map(c => `${c.x},${c.y}`) : []);
  const activeCellsByCoordinate = new Map(cells.filter(c => parseExpiresAt(c.expires_at) > (counts?.dbNow || nowTime)).map(c => [`${c.x},${c.y}`, c]));
  const selectedPresentation = selectedCell ? cellPresentation(selectedCell, counts?.dbNow || nowTime) : null;
  const pvCounts = new Map(pvRanking.map((item:any)=>[String(item.cell.id),Number(item.count)||0]));
  const grid = [];

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const cellData = getCell(x, y);
      const isHeld = !cellData && heldCoordinates.has(`${x},${y}`);
      const isUsed = usedCoordinates.has(`${x},${y}`);
      const isPremium = Boolean(cellData?.is_premium);
      const presentation = cellData ? cellPresentation(cellData, counts?.dbNow || nowTime) : null;
      const editingLabel = !cellData && !isHeld && editingCoordinates.has(x + "," + y) ? (ownEditing && createCell?.x === x && createCell?.y === y ? "編集中" : "ほかのユーザーが編集中") : "";

      grid.push(
        <div
          key={`${x}-${y}`}
          data-cell={`${x},${y}`}
          data-cell-id={cellData?.id?String(cellData.id):undefined}
          title={t(isHeld ? "決済手続き中" : editingLabel || `${x},${y}`)}
          aria-label={t(x + "," + y + " " + (isHeld ? "決済手続き中" : editingLabel))}
          onClick={() => handleCellClick(x, y)}
          className={`
            cursor-pointer
            bg-black
            hover:opacity-80
            cell-frame ${presentation?.ending ? "cell-ending" : presentation?.fresh ? "cell-new" : ""}
            ${isPremium ? "premium-cell" : "border overflow-hidden"}
          `}
          style={{
            width: oneHandActive ? "100%" : CELL_SIZE,
            height: oneHandActive ? "auto" : CELL_SIZE,
            aspectRatio: oneHandActive ? "1 / 1" : undefined,
          }}
        >
          <div className={isPremium ? "premium-cell-inner" : "w-full h-full"}>
            {cellData?.image_url ? (
              <img
                src={cellData.image_url}
                alt={cellData.title}
                className="w-full h-full object-cover"
                draggable={false}
                loading={oneHandActive ? "lazy" : undefined}
                decoding="async"
              />
            ) : cellData || isUsed ? (
              <div className="w-full h-full bg-green-500" />
            ) : isHeld ? <div className="w-full h-full bg-amber-500/70" /> : editingLabel ? <div className="w-full h-full bg-sky-600" /> : null}
            {oneHandActive&&oneHandSort==="pv"&&cellData&&<span dir="ltr" data-testid="cell-pv" className="pointer-events-none absolute bottom-1 right-1 z-10 rounded bg-black/80 px-1 text-[10px] leading-5 text-white">{pvCounts.get(String(cellData.id))||0} PV</span>}
        </div>
      </div>
    );
    }
  }

  if (oneHandActive) {
    const displayOrder = new Map([...activeCellsByCoordinate]
      .sort(([, a], [, b]) => (oneHandSort==="pv"?(pvCounts.get(String(b.id))||0)-(pvCounts.get(String(a.id))||0):0)
        || cellPostingTime(b) - cellPostingTime(a) || (a.y * GRID_SIZE + a.x) - (b.y * GRID_SIZE + b.x))
      .map(([coordinate], index) => [coordinate, index]));
    // Reorder the existing cells, retaining their coordinates and click handlers.
    grid.sort((a, b) => (displayOrder.get(a.props["data-cell"]) ?? GRID_SIZE * GRID_SIZE)
      - (displayOrder.get(b.props["data-cell"]) ?? GRID_SIZE * GRID_SIZE));
  }

  return (
    <main data-monitor-version="1" data-view-mode={oneHandActive ? "one-hand" : "board"} data-browse-sort={oneHandSort} className="min-h-screen xl:h-screen flex flex-col bg-black text-white overflow-y-auto xl:overflow-hidden">
      <header dir="ltr" className="relative grid h-[70px] shrink-0 grid-cols-[76px_minmax(0,1fr)_76px] items-center px-3 md:px-4">
      <div className="justify-self-start"><SiteMenu /></div>
      <h1 className="text-3xl md:text-4xl font-bold text-center">
        Appicel
      </h1>
      <div className="justify-self-end"><LanguageSelector compact /></div>
      </header>
      <TranslationNotice />
      <AnnouncementBar />
      <div data-testid="board-legend" dir="ltr" className="min-h-10 shrink-0 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-2 text-center text-xs sm:text-sm">
        <span dir="auto" aria-live="polite">{t(availabilityError ? "残りセル数を取得できません。再読み込みしてください。"
          : counts ? `残り${counts.remaining}/1024` : "空き状況を取得中…")}</span>
        <span dir="auto" className="text-sky-400">{t("■ 編集中")}</span>
        <span dir="auto" className="text-amber-400">{t("■ 決済手続き中")}</span>
      </div>
      {oneHandActive && <div data-testid="one-hand-sort" className="shrink-0 px-3 pb-3 text-center">
        <div role="group" aria-label={t("表示順")} className="flex flex-wrap justify-center gap-2">
          {(["newest","pv"] as const).map(sort=><button key={sort} type="button" aria-pressed={oneHandSort===sort} onClick={()=>changeOneHandSort(sort)} className={`min-h-11 rounded-full border px-5 text-sm ${oneHandSort===sort?"border-white bg-white text-black font-bold":"border-zinc-700 bg-zinc-900 text-zinc-300"}`}>{t(sort==="newest"?"新着順":"PV順")}</button>)}
        </div>
        <p className="pt-2 text-xs text-zinc-400">{t(oneHandSort==="pv"?"直近24時間の閲覧数順・横4列":"新着順・横4列で閲覧")}</p>
      </div>}
      {checkoutStatus && ["open", "recovering", "processing", "error"].includes(checkoutStatus.status) && (
        <div className="shrink-0 text-center p-2 bg-amber-950 text-sm">
          {t(checkoutStatus.status === "error" ? "決済状況を確認できません。" : "決済手続き中のセルがあります。再試行では同じ注文を再開します。")}
          <button disabled={checkoutBusy} className="underline mx-2" onClick={() => refreshCheckout("resume")}>{t("決済を再開・確認")}</button>
          <button disabled={checkoutBusy} className="underline mx-2" onClick={() => refreshCheckout("cancel")}>{t("キャンセルして解除")}</button>
          {checkoutStatus.status === "recovering" && <span>{t("通信結果を確認中です。確認できない間は期限まで確保します。")}</span>}
          {checkoutStatus.status === "error" && <span>{t("決済状況を取得できません。再確認してください。")}</span>}
        </div>
      )}
      
      {cellNotice && isActiveCell(cellNoticeCell, counts?.dbNow || nowTime) && (
      <div className="h-10 shrink-0 flex items-center justify-center">
          <button
            onClick={() => {
              if (cellNoticeCell) {
                openCell(cellNoticeCell);
              }
            }}
            className="px-4 py-2 rounded-full bg-green-500/20 border border-green-400 text-green-300 text-sm font-bold animate-bounce hover:bg-green-500/30"
          >
            {t(cellNotice)}
          </button>
      </div>
      )}

      <div
        className="flex flex-col xl:flex-1 xl:min-h-0 overflow-visible xl:overflow-hidden"
      >
        <div
          ref={containerRef}
          id="appicel-board"
          dir="ltr"
          data-testid="board-viewport"
          aria-busy={!oneHandActive && !boardReady}
          style={{ pointerEvents: oneHandActive || boardReady ? undefined : "none", touchAction: oneHandActive ? "pan-y pinch-zoom" : undefined, paddingBottom: oneHandActive ? "calc(6rem + env(safe-area-inset-bottom, 0px))" : undefined }}
          className={oneHandActive ? "w-full min-w-0 px-3 pb-24" : "h-[68vh] xl:h-full w-full min-w-0 flex items-center justify-center overflow-hidden touch-none"}
          onWheel={oneHandActive ? undefined : handleWheel}
          onPointerDown={oneHandActive ? undefined : handlePointerDown}
          onPointerMove={oneHandActive ? undefined : handlePointerMove}
          onPointerUp={oneHandActive ? undefined : endBoardPointer}
          onPointerCancel={oneHandActive ? undefined : endBoardPointer}
          onLostPointerCapture={oneHandActive ? undefined : endBoardPointer}
          onPointerLeave={oneHandActive ? undefined : e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) endBoardPointer(e); }}
          onTouchStart={oneHandActive ? undefined : handleTouchStart}
          onTouchMove={oneHandActive ? undefined : handleTouchMove}
          onTouchEnd={oneHandActive ? undefined : endBoardTouch}
          onTouchCancel={oneHandActive ? undefined : endBoardTouch}
        >
          <div
            className="grid shrink-0 select-none"
            data-testid="board-grid"
            style={{
              width: oneHandActive ? "100%" : boardSize,
              height: oneHandActive ? "auto" : boardSize,
              gap: oneHandActive ? 8 : GAP_SIZE,
              gridTemplateColumns: oneHandActive ? "repeat(4, minmax(0, 1fr))" : `repeat(${GRID_SIZE}, ${CELL_SIZE}px)`,
              transform: oneHandActive ? "none" : `translate(${position.x}px, ${position.y}px) scale(${scale})`,
              transformOrigin: "center center",
              visibility: oneHandActive || boardReady ? "visible" : "hidden",
            }}
          >
            {grid}
          </div>
        </div>

      </div>

      <nav aria-label={t("スマホの閲覧モード")} className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-zinc-800 bg-black/95 px-3 pt-2 md:hidden" style={{ paddingBottom: "max(8px, env(safe-area-inset-bottom))" }}>
        <button type="button" aria-pressed={oneHandActive} aria-controls="appicel-board" onClick={toggleOneHandMode}
          className="min-h-12 flex-1 rounded-xl border border-zinc-600 bg-zinc-900 px-4 text-sm font-bold active:bg-zinc-700">
          {t(oneHandActive ? "通常の盤面に戻る" : "片手モード（4列）")}
        </button>
        {oneHandActive && <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="min-h-12 rounded-xl border border-zinc-600 bg-zinc-900 px-4 text-sm active:bg-zinc-700">{t("↑ 先頭")}</button>}
      </nav>

      {selectedCell && isActiveCell(selectedCell, counts?.dbNow || nowTime) && (
        <div data-testid="cell-detail" className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
          <div className="relative bg-zinc-900 p-6 rounded-xl w-[400px] max-w-[90vw] max-h-[90vh] overflow-y-auto border border-gray-700">
            <button
              onClick={() => {
                setSelectedCell(null);
                setSelectedCellLinks([]);
                setSelectedCellImages([]);
                setComments([]);
                setCommentAuthor("");
                setCommentBody("");
              }}
              className="absolute top-3 right-3 z-50 w-10 h-10 flex items-center justify-center text-3xl leading-none text-gray-400 hover:text-white rounded-full cursor-pointer"
            >
              ×
            </button>

            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pr-10 text-[11px] text-gray-400">
              <div>
                {selectedPresentation?.fresh && <span className="text-green-400 mr-2">{t("新着")}</span>}
                {t(selectedPresentation?.ending ? "残り" + selectedPresentation.minutes + "分" : "残り " + formatRemaining(selectedCell.expires_at))}
              </div>

              <p dir="ltr" className="ms-auto shrink-0 text-gray-500">
                {selectedCell.x}.{selectedCell.y}
              </p>
            </div>
            
            <h2 className="text-2xl font-bold mb-2 break-words [overflow-wrap:anywhere]"><PublicText item={{kind:"cell",id:String(selectedCell.id),field:"title"}}>{selectedCell.title}</PublicText></h2>
            <TranslationNotice />

            {selectedCell.author && (
              <p className="text-sm text-gray-400 mb-4 break-words [overflow-wrap:anywhere]">{t("投稿者：")}{selectedCell.author === "名無し" ? t("名無し") : selectedCell.author}
              </p>
            )}

            {getDetailSlides().length > 0 && (
              <div className="relative mb-6 select-none group">
                <div
                  ref={detailImageAreaRef}
                  onPointerDown={handleImagePointerDown}
                  onPointerMove={handleImagePointerMove}
                  onPointerUp={handleImagePointerUp}
                  onWheel={handleDetailImageWheel}
                  onTouchStart={handleDetailImageTouchStart}
                  onTouchMove={handleDetailImageTouchMove}
                  onPointerCancel={() => {
                    imageDragRef.current.isDragging = false;
                    detailImagePanRef.current.isPanning = false;
                    setIsImageDragging(false);
                    setImageDragOffset(0);
                  }}
                  className="relative overflow-hidden cursor-grab active:cursor-grabbing rounded-lg"
                  style={{
                    touchAction: detailImageZoom > 1 ? "none" : "pan-y",
                  }}
                >
                  <div
                    className="flex"
                    onTransitionEnd={handleSlideTransitionEnd}
                    style={{
                      transform:
                        getDetailSlides().length > 1
                          ? `translateX(calc(${-slidePosition * 100}% + ${imageDragOffset}px))`
                          : `translateX(${imageDragOffset}px)`,
                      transition:
                        isImageDragging || !isSlideAnimating
                          ? "none"
                          : "transform 220ms ease",
                    }}
                  >
                    {getLoopSlides().map((slide, index) => (
                      <div
                        key={index}
                        className="relative w-full shrink-0 flex items-center justify-center"
                      >
                        {slide.kind === "video" ? (
                          <div className="relative aspect-square max-h-[60vh] w-full rounded-lg bg-black">
                            {activeImageIndex === 0 && index === (getDetailSlides().length > 1 ? 1 : 0) && (
                              <CellVideo key={selectedCell.id} cellId={String(selectedCell.id)} />
                            )}
                          </div>
                        ) : (
                          <img
                            src={slide.image.original_image_url || slide.image.image_url}
                            alt={`${selectedCell.title}-${index + 1}`}
                            draggable={false}
                            style={{
                              transform:
                                getDetailSlides().length === 1 || index === slidePosition
                                  ? `translate(${detailImagePan.x}px, ${detailImagePan.y}px) scale(${detailImageZoom})`
                                  : "scale(1)",
                              transition:
                                detailImagePanRef.current.isPanning
                                  ? "none"
                                  : "transform 160ms ease",
                              transformOrigin: "center center",
                            }}
                            className="w-full max-h-[60vh] object-contain rounded-lg"
                          />
                        )}
                      </div>
                    ))}
                  </div>

                  {getDetailSlides().length > 1 && (
                    <>
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          showPrevImage();
                        }}
                        className={`
                          absolute
                          z-20
                          left-2
                          top-1/2
                          -translate-y-1/2
                          w-10
                          h-10
                          rounded-full
                          bg-black/50
                          hover:bg-black/70
                          text-white
                          text-3xl
                          flex
                          items-center
                          justify-center
                          transition-opacity
                          ${isImageNavVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}
                          md:opacity-0
                          md:pointer-events-none
                          md:group-hover:opacity-100
                          md:group-hover:pointer-events-auto
                        `}
                      >
                        ‹
                      </button>

                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          showNextImage();
                        }}
                        className={`
                        absolute
                        z-20
                        right-2
                        top-1/2
                        -translate-y-1/2
                        w-10
                        h-10
                        rounded-full
                        bg-black/50
                        hover:bg-black/70
                        text-white
                        text-3xl
                        flex
                        items-center
                        justify-center
                        transition-opacity
                        ${isImageNavVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}
                        md:opacity-0
                        md:pointer-events-none
                        md:group-hover:opacity-100
                        md:group-hover:pointer-events-auto
                      `}
                    >
                      ›
                    </button>
                  </>
                )}
              </div>

              {getDetailSlides().length > 1 && (
                <div className="flex justify-center gap-2 mt-3">
                  {getDetailSlides().map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => {
                        resetDetailImageZoom();
                        setActiveImageIndex(index);
                        setSlidePosition(index + 1);
                        setIsSlideAnimating(true);
                      }}
                      className={`w-2 h-2 rounded-full ${
                        index === activeImageIndex
                          ? "bg-white"
                          : "bg-gray-600"
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

            {(
              selectedCellLinks.length > 0
                ? selectedCellLinks
                : selectedCell.link_url
                ? [
                    {
                      link_type: selectedCell.link_type,
                      link_url: selectedCell.link_url,
                    },
                  ]
                : []
          ).length > 0 && (
            <div className="flex flex-wrap gap-3 mb-4">
              {(
                selectedCellLinks.length > 0
                  ? selectedCellLinks
                  : selectedCell.link_url
                    ? [
                        {
                          link_type: selectedCell.link_type,
                          link_url: selectedCell.link_url,
                        },
                      ]
                    : []
              ).filter((link: any) => postLinkHref(link.link_url)).map((link: any, index: number) => (
                <a
                  key={index}
                  href={postLinkHref(link.link_url)}
                  target="_blank"
                  rel="noreferrer"
                  className="
                    inline-flex
                    items-center
                    justify-center
                    w-12
                    h-12
                    rounded-full
                    bg-zinc-800
                    hover:bg-zinc-700
                  "
                >
                  {LinkIcon(link.link_type)}
                </a>
              ))}
            </div>
          )}

            <p className="text-gray-300 whitespace-pre-wrap mb-6 break-words [overflow-wrap:anywhere]">
              <PublicText item={{kind:"cell",id:String(selectedCell.id),field:"description"}}>{selectedCell.description || ""}</PublicText>
            </p>
            
            {selectedCell.comments_enabled === false ? (
              <div className="border-t border-gray-700 pt-4 mt-4">
              <p className="text-sm text-gray-500 text-center">{t("コメント欄はオフです")}</p>
            </div>
          ) : (
            <div className="border-t border-gray-700 pt-4 mt-4">
              <h3 className="text-lg font-bold mb-3">{t("コメント") + " "}{comments.length}/100
              </h3>

              <div className="space-y-3 mb-4 max-h-48 overflow-y-auto">
                {comments.map((comment) => (
                  <div
                    key={comment.id}
                    className="bg-zinc-800 p-3 rounded"
                  >
                    <div className="text-sm text-gray-400 mb-1">
                      {comment.author && comment.author !== "名無し" ? comment.author : t("名無し")}
                    </div>

                    <div className="text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                      <PublicText item={{kind:"comment",id:String(comment.id),field:"body"}}>{comment.body}</PublicText>
                    </div>
                  </div>
                ))}
              </div>

              <input
                value={commentAuthor}
                onChange={(e) => setCommentAuthor(e.target.value)}
                maxLength={10}
                placeholder={t("名前（10文字まで・未入力なら名無し）")}
                className="w-full p-2 mb-2 bg-zinc-800 text-white placeholder-gray-400 rounded"
              />

              <textarea
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                maxLength={150}
                placeholder={t("コメント本文（150文字まで）")}
                className="w-full p-2 mb-2 bg-zinc-800 text-white placeholder-gray-400 rounded"
              />

              <button
                onClick={saveComment}
                disabled={isCommentSubmitting}
                className="bg-white text-black px-4 py-2 rounded disabled:opacity-50"
              >
                {t(isCommentSubmitting ? "投稿中…" : "コメント投稿")}
              </button>
            </div>
          )}

          <div className="flex justify-end gap-3 mt-4">
            {selectedCell.has_delete_password && (
              <button
                onClick={() => userDeleteCell(selectedCell)}
                className="text-[11px] text-blue-300/80 hover:text-blue-300"
              >{t("投稿者削除")}</button>
            )}
          </div>
                    </div>
                  </div>
                )}

      {choosingAnotherCell && <div className="fixed bottom-4 left-4 z-50 bg-zinc-900 border border-sky-400 p-4">{t("入力内容を保持しています。別の空きセルを選んでください。")}<button className="underline ml-3" onClick={() => setChoosingAnotherCell(false)}>{t("フォームに戻る")}</button></div>}
      {createCell && !choosingAnotherCell && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
          <div className="relative bg-zinc-900 p-6 rounded-xl w-[400px] max-w-[90vw] max-h-[90vh] overflow-y-auto border border-gray-700">
            <button
              onClick={() => {
                setCreateCell(null);
                clearVideo();
                setTitle("");
                setAuthor("");
                setLinkType("other");
                setLinkUrl("");
                setLinks([
                  {
                    link_type: "other",
                    link_url: "",
                  },
                ]);
                setDescription("");
                setDeletePassword("");
                setSelectedPlanId("normal_free_1d");
                setCommentsDisabled(false);
                setImageFiles([]);
                setImagePreviews([]);
                setCrop({ x: 0, y: 0 });
                setZoom(1);
                setCroppedAreaPixels(null);
              }}
              className="absolute top-3 right-3 z-50 w-10 h-10 flex items-center justify-center text-3xl leading-none text-gray-400 hover:text-white rounded-full cursor-pointer"
            >
              ×
            </button>

            <p className="text-[11px] text-gray-500 text-center mb-2">
              {createCell.x}.{createCell.y}
            </p>

            <h2 className="text-xl mb-4">{t("新規投稿")}</h2>
            <p role="status" className="text-sm text-sky-300 mb-2">{t(heldCoordinates.has(createCell.x + "," + createCell.y) ? "決済手続き中" : ownEditing ? "編集中" : editingCoordinates.has(createCell.x + "," + createCell.y) || editorState.status === "busy" ? "ほかのユーザーが編集中" : editorState.status === "limit" ? "編集優先権の上限（5分）に達しました" : editorState.status === "owner_limit" ? "このブラウザの別のフォームが編集中です" : editorState.status === "error" ? "編集状態を確認できません" : "表示中に15秒経つと編集優先権を確認します")}</p>
            <button type="button" className="underline text-sm mb-4" disabled={isSavingCell} onClick={() => setChoosingAnotherCell(true)}>{t("入力を保持して別の空きセルを選ぶ")}</button>

            <select
              value={selectedPlanId}
              onChange={(e) => {
                const nextPlanId = e.target.value as keyof typeof PLANS;
                const nextPlan = PLANS[nextPlanId];

                setSelectedPlanId(nextPlanId);
                setLinks((prev) => prev.slice(0, nextPlan.linkMax));
                setImageFiles((prev) => prev.slice(0, nextPlan.imageMax));
                setImagePreviews((prev) => prev.slice(0, nextPlan.imageMax));
              
                if (!nextPlanId.startsWith("premium_")) {
                  setCommentsDisabled(false);
                  clearVideo();
                }
              }}
              className="w-full p-2 mb-2 bg-zinc-800 text-white rounded"
            >
            
              {Object.entries(PLANS).map(([id, plan]) => (
                <option key={id} value={id}>
                  {t(plan.label)} / {t(plan.priceText)}
                </option>
              ))}
            </select>

            {selectedPlanId.startsWith("premium_") && <section className="mb-4 rounded border border-gray-700 p-3" aria-label={t("動画の添付")}>
              <p className="text-sm mb-2">{t("動画（任意）")}</p>
              <p className="text-xs text-gray-400 mb-2">{t(VIDEO_HELP)}</p>
              <label className="block">
                <input
                  aria-label={t("動画を選択・差し替え")}
                  type="file"
                  accept={VIDEO_ACCEPT}
                  className="peer sr-only"
                  disabled={isSavingCell || videoChecking || Boolean(checkoutDraftRef.current)}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void selectVideo(file);
                  }}
                />
                <span className="block cursor-pointer rounded bg-blue-600 py-2 text-center text-sm font-bold text-white hover:bg-blue-500 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-white peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                  {t(videoFile ? "動画を変更" : "動画を選択")}
                </span>
              </label>
              {videoProgress && <p role="status" className="text-sm text-sky-300">{t(videoProgress)}</p>}
              {videoChecking && <p role="status">{t("動画情報を確認中…")}</p>}
              {videoFile && <p className="text-sm break-all">{videoFile.name}<button type="button" className="underline ml-2" disabled={isSavingCell || Boolean(checkoutDraftRef.current)} onClick={clearVideo}>{t("動画を取り外す")}</button></p>}
              {videoError && <p role="alert" className="text-sm text-red-300">{t(videoError)}</p>}
            </section>}

            {selectedPlanId.startsWith("premium_") && (
              <label className="flex items-center gap-2 text-sm text-gray-300 mb-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={commentsDisabled}
                  onChange={(e) => setCommentsDisabled(e.target.checked)}
                  className="w-4 h-4"
                />{t("コメント欄オフ")}</label>
            )}
            
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-describedby="post-title-count"
              aria-invalid={(postText.counts.title ?? 0) > postText.limits.title || undefined}
              placeholder={t("タイトル（{count}文字まで・必須）",{count:POST_TEXT_LIMITS.title})}
              className="w-full p-2 mb-3 bg-zinc-800 text-white placeholder-gray-400 rounded"
            />
            <p id="post-title-count" data-testid="post-title-count" aria-live="polite" className={`-mt-2 mb-3 text-end text-xs ${(postText.counts.title ?? 0) > postText.limits.title ? "text-red-400" : "text-zinc-400"}`}>{t("{used}/{limit}文字",{used:postText.counts.title ?? "—",limit:postText.limits.title})}</p>

            <input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              aria-describedby="post-author-count"
              aria-invalid={(postText.counts.author ?? 0) > postText.limits.author || undefined}
              placeholder={t("投稿者名（{count}文字まで・空欄なら名無し）",{count:POST_TEXT_LIMITS.author})}
              className="w-full p-2 mb-3 bg-zinc-800 text-white placeholder-gray-400 rounded"
            />
            <p id="post-author-count" data-testid="post-author-count" aria-live="polite" className={`-mt-2 mb-3 text-end text-xs ${(postText.counts.author ?? 0) > postText.limits.author ? "text-red-400" : "text-zinc-400"}`}>{t("{used}/{limit}文字",{used:postText.counts.author ?? "—",limit:postText.limits.author})}</p>

            <div className="mb-3">
              <p className="text-sm font-bold mb-2">
                {t("リンク（最大{count}個）",{count:PLANS[selectedPlanId as keyof typeof PLANS].linkMax})}
              </p>

              <div className="space-y-2">
                {links.map((link, index) => (
                  <div key={index} className="bg-zinc-800 p-2 rounded">
                    <div className="flex gap-2 mb-2">
                      <select
                        value={link.link_type}
                        onChange={(e) =>
                          updateLink(index, "link_type", e.target.value)
                        }
                        className="w-32 p-2 bg-zinc-700 text-white rounded"
                      >
                        {LINK_TYPES.map((type) => (
                          <option key={type.value} value={type.value}>
                        {t(type.label)}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => removeLinkInput(index)}
                        className="px-3 bg-zinc-700 hover:bg-zinc-600 rounded text-sm"
                      >{t("削除")}</button>
                    </div>

                    <input
                      dir="ltr"
                      value={link.link_url}
                      onChange={(e) =>
                        updateLink(index, "link_url", e.target.value)
                      }
                      placeholder={t("リンクURL")}
                      aria-invalid={!validatePostLink(link.link_url).ok}
                      aria-describedby={`post-link-error-${index}`}
                      className="w-full p-2 bg-zinc-700 text-white placeholder-gray-400 rounded"
                    />
                    {!validatePostLink(link.link_url).ok && (
                      <p id={`post-link-error-${index}`} role="alert" className="mt-1 text-sm text-red-400">
                        {t(POST_LINK_ERROR)}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {links.length < PLANS[selectedPlanId as keyof typeof PLANS].linkMax && (
                <button
                  type="button"
                  onClick={addLinkInput}
                  className="mt-2 text-sm text-blue-400 hover:text-blue-300"
                >{t("＋リンクを追加")}</button>
              )}
            </div>

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              aria-describedby="post-body-count post-text-error"
              aria-invalid={Boolean(postText.error) || undefined}
              placeholder={t(`本文（${
                PLANS[selectedPlanId as keyof typeof PLANS].descriptionMax
              }文字まで）`)}
              className="w-full p-2 mb-3 bg-zinc-800 text-white placeholder-gray-400 rounded"
            />
            <p id="post-body-count" data-testid="post-body-count" aria-live="polite" className={`-mt-2 mb-3 text-end text-xs ${(postText.counts.description ?? 0) > postText.limits.description ? "text-red-400" : "text-zinc-400"}`}>{t("{used}/{limit}文字",{used:postText.counts.description ?? "—",limit:postText.limits.description})}</p>
            <p id="post-text-error" role={postText.error ? "alert" : undefined} className="mb-3 text-sm text-red-400">{postText.error ? t(postText.error) : ""}</p>

            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              maxLength={128}
              minLength={12}
              autoComplete="new-password"
              placeholder={t("削除用パスワード（任意・12文字以上）")}
              className="w-full p-2 mb-2 bg-zinc-800 text-white placeholder-gray-400 rounded"
            />

            <p className="text-[11px] text-gray-500 mb-3">{t("設定した場合のみ、期限前に自分で削除できます。")}</p>

            <div className="mb-4">
              <p className="text-sm font-bold mb-2">
                {t("画像（最大{count}枚）",{count:PLANS[selectedPlanId as keyof typeof PLANS].imageMax})}
              </p>

              <div className="space-y-2">
                {Array.from({
                  length: Math.min(
                    imageFiles.length + 1,
                    PLANS[selectedPlanId as keyof typeof PLANS].imageMax
                  ),
                }).map((_, index) => (
                  <div
                    key={index}
                    className="bg-zinc-800 p-2 rounded"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-sm text-gray-300">
                        {t("{count}枚目",{count:index+1})}
                        {index === 0 && " " + t("（セル表示用）")}
                      </p>

                      {index > 0 && imagePreviews[index] && <img data-testid="selected-image-thumbnail" src={imagePreviews[index]} alt={t("{count}枚目",{count:index+1})} className="mt-2 h-16 w-16 rounded border border-zinc-600 bg-black object-contain" />}
                    {imageFiles[index] && (
                        <button
                          type="button"
                          onClick={() => {
                            if (imagePreviews[index]) {
                              URL.revokeObjectURL(imagePreviews[index]);
                            }

                            setImageFiles((prev) =>
                              prev.filter((_, i) => i !== index)
                            );

                            setImagePreviews((prev) =>
                              prev.filter((_, i) => i !== index)
                            );

                            if (index === 0) {
                              setCrop({ x: 0, y: 0 });
                              setZoom(1);
                              setCroppedAreaPixels(null);
                            }
                          }}
                          className="text-xs text-red-400 hover:text-red-300"
                        >{t("削除")}</button>
                      )}
                    </div>

                    <label className="block cursor-pointer">
                      <div className="bg-blue-600 hover:bg-blue-500 text-white text-center py-2 rounded font-bold text-sm">
                        {t(imageFiles[index] ? "画像を変更" : `${index + 1}枚目を選択`)}
                      </div>

                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];

                          if (!file) return;

                          const currentPlan =
                            PLANS[selectedPlanId as keyof typeof PLANS];

                          if (index >= currentPlan.imageMax) {
                            alert(t(`画像は最大${currentPlan.imageMax}枚までです`));
                            return;
                          }

                          if (imagePreviews[index]) {
                            URL.revokeObjectURL(imagePreviews[index]);
                          }

                          const previewUrl = URL.createObjectURL(file);

                          setImageFiles((prev) => {
                            const next = [...prev];
                            next[index] = file;
                            return next;
                          });

                          setImagePreviews((prev) => {
                            const next = [...prev];
                            next[index] = previewUrl;
                            return next;
                          });

                          if (index === 0) {
                            setCrop({ x: 0, y: 0 });
                            setZoom(1);
                            setCroppedAreaPixels(null);
                          }
                        }}
                        className="hidden"
                      />
                    </label>

                    {imageFiles[index] && (
                      <p className="text-xs text-gray-400 mt-2 truncate">{t("選択中：")}{imageFiles[index].name}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
            
            {imagePreviews[0] && (
              <div className="mb-4">
                <p className="text-xs text-gray-400 mb-2">{t("1枚目をセル表示用にトリミングしてください")}</p>

                <div className="h-[300px] relative mb-3 bg-black rounded overflow-hidden">
                  <Cropper
                    image={imagePreviews[0]}
                    crop={crop}
                    zoom={zoom}
                    minZoom={0.5}
                    maxZoom={4}
                    zoomSpeed={0.15}
                    aspect={1}
                    restrictPosition={false}
                    objectFit="contain"
                    onCropChange={setCrop}
                    onZoomChange={setZoom}
                    onCropComplete={(_, pixels) =>
                      setCroppedAreaPixels(pixels)
                    }
                  />
                </div>
              </div>
            )}

            <button
              onClick={saveCell}
              disabled={isSavingCell || videoChecking}
              className={`
                bg-white
                text-black
                px-4
                py-2
                rounded
                font-bold
                flex
                items-center
                justify-center
                gap-2
                ${isSavingCell ? "opacity-70 cursor-not-allowed" : "hover:bg-gray-200"}
              `}
            >
              {isSavingCell && (
                <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
              )}

              {t(isSavingCell
                ? selectedPlanId === "normal_free_1d"
                  ? "保存中..."
                  : "決済ページを準備中..."
                : selectedPlanId === "normal_free_1d"
                  ? "保存"
                  : "決済へ進む")}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

async function getCroppedImage(
  imageSrc: string,
  crop: any
): Promise<Blob> {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = imageSrc;

  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = reject;
  });

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  if (!ctx) throw new Error("Canvas error");

  const cropX = Math.round(crop.x);
  const cropY = Math.round(crop.y);
  const cropWidth = Math.round(crop.width);
  const cropHeight = Math.round(crop.height);

  canvas.width = cropWidth;
  canvas.height = cropHeight;

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, cropWidth, cropHeight);

  const sourceX = Math.max(cropX, 0);
  const sourceY = Math.max(cropY, 0);
  const sourceRight = Math.min(
    cropX + cropWidth,
    image.naturalWidth
  );
  const sourceBottom = Math.min(
    cropY + cropHeight,
    image.naturalHeight
  );

  const sourceWidth = sourceRight - sourceX;
  const sourceHeight = sourceBottom - sourceY;

  const destX = sourceX - cropX;
  const destY = sourceY - cropY;

  if (sourceWidth > 0 && sourceHeight > 0) {
    ctx.drawImage(
      image,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      destX,
      destY,
      sourceWidth,
      sourceHeight
    );
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) throw new Error("Blob error");
      resolve(blob);
    }, "image/jpeg");
  });
}
