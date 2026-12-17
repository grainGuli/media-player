import { useEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import "./App.css";

type MediaKind = "audio" | "video" | "image";
type Tab = MediaKind;

interface MediaItem {
  path: string;
  name: string;
  kind: MediaKind;
  title: string;
  artist: string;
  album: string;
  duration: number | null;
}

const TABS: { key: Tab; label: string }[] = [
  { key: "audio", label: "音乐" },
  { key: "video", label: "视频" },
  { key: "image", label: "图片" },
];


function fmt(sec: number): string {
  if (!isFinite(sec) || sec < 0) return "--:--";
  const t = Math.floor(sec);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export default function App() {
  const [folders, setFolders] = useState<string[]>([]);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [tab, setTab] = useState<Tab>("audio");
  const [status, setStatus] = useState("就绪");
  const [playing, setPlaying] = useState<string | null>(null);
  const [videoOpen, setVideoOpen] = useState(false);
  const [imagePos, setImagePos] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [seeking, setSeeking] = useState(false);
  const [seekPos, setSeekPos] = useState(0);
  const seekingRef = useRef(false);
  const seekPosRef = useRef(0);
  const [slideshow, setSlideshow] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);


  const visible = useMemo(() => items.filter((i) => i.kind === tab), [items, tab]);
  const current = useMemo(() => items.find((i) => i.path === playing) || null, [items, playing]);
  const audioList = useMemo(() => items.filter((i) => i.kind === "audio"), [items]);
  const imageList = useMemo(() => items.filter((i) => i.kind === "image"), [items]);
  const currentImage = imagePos !== null ? imageList[imagePos] : null;

  // 载入配置文件夹
  useEffect(() => {
    (async () => {
      try {
        const f = await invoke<string[]>("load_folders");
        setFolders(f);
      } catch (e) {
        setStatus("读取文件夹失败: " + e);
      }
    })();
  }, []);

  // 文件夹变化则重新扫描
  useEffect(() => {
    if (folders.length === 0) return;
    let cancelled = false;
    (async () => {
      setStatus("正在扫描媒体库...");
      try {
        const list = await invoke<MediaItem[]>("scan_media", { folders });
        if (cancelled) return;
        setItems(list);
        setStatus(`共发现 ${list.length} 个媒体文件`);
      } catch (e) {
        if (!cancelled) setStatus("扫描失败: " + e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [folders]);


  // 音频源切换
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (current && current.kind === "audio") {
      const url = convertFileSrc(current.path);
      if (a.src !== url) a.src = url;
      a.play().catch(() => {});
    } else {
      a.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  // 幻灯片
  useEffect(() => {
    if (!slideshow || imagePos === null) return;
    const id = setInterval(() => {
      setImagePos((p) => (p === null ? 0 : (p + 1) % Math.max(imageList.length, 1)));
    }, 3000);
    return () => clearInterval(id);
  }, [slideshow, imagePos, imageList.length]);

  async function addFolders() {
    try {
      const sel = await open({ directory: true, multiple: true, title: "选择媒体文件夹" });
      if (!sel) return;
      const arr = (Array.isArray(sel) ? sel : [sel]).filter(Boolean) as string[];
      const next = Array.from(new Set([...folders, ...arr]));
      setFolders(next);
      await invoke("save_folders", { folders: next });
    } catch (e) {
      setStatus("选择文件夹失败: " + e);
    }
  }

  async function removeFolder(p: string) {
    const next = folders.filter((f) => f !== p);
    setFolders(next);
    await invoke("save_folders", { folders: next });
  }

  function playItem(item: MediaItem) {
    setPlaying(item.path);
    if (item.kind === "image") {
      setImagePos(imageList.findIndex((i) => i.path === item.path));
      setSlideshow(false);
    } else if (item.kind === "video") {
      setVideoOpen(true);
    }
  }

  function stepAudio(delta: number) {
    if (audioList.length === 0) return;
    const idx = audioList.findIndex((i) => i.path === playing);
    const nextIdx = idx < 0 ? 0 : (idx + delta + audioList.length) % audioList.length;
    playItem(audioList[nextIdx]);
  }

  function toggleAudio() {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }

  function stopAudio() {
    const a = audioRef.current;
    if (!a) return;
    a.pause();
    a.currentTime = 0;
    setPosition(0);
  }

  function seekTo(v: number) {
    const a = audioRef.current;
    if (a) {
      a.currentTime = Math.max(0, v);
      setPosition(Math.max(0, v));
    }
  }

  function nextVideo() {
    const list = items.filter((i) => i.kind === "video");
    if (list.length === 0) return;
    const idx = list.findIndex((i) => i.path === playing);
    setPlaying(list[(idx + 1) % list.length].path);
    setVideoOpen(true);
  }

  function backToVideoGrid() {
    setVideoOpen(false);
    setPlaying(null);
  }

  return (
    <div className="app">
      <div className="backdrop-glow glow-a" />
      <div className="backdrop-glow glow-b" />

      <aside className="sidebar glass">
        <div className="brand">Media Player</div>
        <div className="brand-sub">本地音乐 · 视频 · 图片</div>

        <nav className="tabs">
          {TABS.map((t) => (
            <button
              key={t.key}
              className={`tab ${tab === t.key ? "active" : ""}`}
              onClick={() => {
                setTab(t.key);
                if (t.key !== "video") setVideoOpen(false);
                if (t.key !== "image") setImagePos(null);
              }}
            >
              <span className="dot" />
              {t.label}
            </button>
          ))}
        </nav>

        <div className="section-title">媒体文件夹</div>
        <div className="folder-list">
          {folders.map((f) => (
            <div className="folder-row glass-soft" key={f}>
              <div className="folder-info">
                <span className="folder-name">{fileName(f)}</span>
                <span className="folder-path">{f}</span>
              </div>
              <button className="icon-btn" title="移除" onClick={() => removeFolder(f)}>
                ×
              </button>
            </div>
          ))}
          {folders.length === 0 && <div className="folder-empty">尚未添加文件夹</div>}
        </div>
        <button className="btn add-folder" onClick={addFolders}>
          ＋ 添加文件夹
        </button>
        <div className="spacer" />
        <div className="status">{status}</div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div className="title-wrap">
            <h1>{TABS.find((t) => t.key === tab)?.label}</h1>
            <span className="count">{visible.length} 个项目</span>
          </div>
          <div className="top-actions">
            <button className="btn" onClick={() => setFolders([...folders])}>
              刷新
            </button>
            <button className="btn accent" onClick={addFolders}>
              添加文件夹
            </button>
          </div>
        </header>

        <section className="body">
          {tab === "audio" && (
            <div className="track-list">
              {visible.map((item, pos) => (
                <div
                  key={item.path}
                  className={`track glass-soft ${playing === item.path ? "active" : ""}`}
                  onClick={() => playItem(item)}
                >
                  <div className="track-index">
                    {playing === item.path && isPlaying ? "▶" : String(pos + 1).padStart(2, "0")}
                  </div>
                  <div className="track-main">
                    <div className="track-title">{item.title}</div>
                    <div className="track-sub">
                      {item.artist ? `${item.artist} — ${item.album}` : item.name}
                    </div>
                  </div>
                  <div className="track-dur">{fmt(item.duration ?? 0)}</div>
                </div>
              ))}
              {visible.length === 0 && <Empty />}
            </div>
          )}

          {tab === "video" &&
            (videoOpen && current && current.kind === "video" ? (
              <div className="video-player">
                <div className="player-head">
                  <span className="now-title">{current.title}</span>
                  <div className="head-actions">
                    <button className="btn" onClick={backToVideoGrid}>
                      ← 返回列表
                    </button>
                    <button className="btn" onClick={() => openPath(current.path).catch(() => {})}>
                      系统播放器打开
                    </button>
                  </div>
                </div>
                <video
                  key={current.path}
                  className="video-el"
                  src={convertFileSrc(current.path)}
                  controls
                  autoPlay
                  onEnded={nextVideo}
                />
              </div>
            ) : (
              <div className="grid">
                {visible.map((item) => (
                  <div key={item.path} className="card glass-soft" onClick={() => playItem(item)}>
                    <VideoThumb path={item.path} />
                    <div className="card-title">{item.title}</div>
                  </div>
                ))}
                {visible.length === 0 && <Empty />}
              </div>
            ))}

          {tab === "image" &&
            (imagePos !== null && currentImage ? (
              <div className="image-viewer">
                <div className="player-head">
                  <span className="now-title">
                    {imagePos + 1} / {imageList.length} · {currentImage.name}
                  </span>
                  <div className="head-actions">
                    <button className="btn" onClick={() => setImagePos((p) => ((p ?? 0) + imageList.length - 1) % imageList.length)}>
                      上一张
                    </button>
                    <button className="btn" onClick={() => setImagePos((p) => ((p ?? 0) + 1) % imageList.length)}>
                      下一张
                    </button>
                    <button className={`btn ${slideshow ? "accent" : ""}`} onClick={() => setSlideshow((s) => !s)}>
                      {slideshow ? "停止幻灯" : "幻灯片"}
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        setImagePos(null);
                        setSlideshow(false);
                      }}
                    >
                      返回网格
                    </button>
                  </div>
                </div>
                <div className="image-stage">
                  <img src={convertFileSrc(currentImage.path)} alt={currentImage.name} />
                </div>
              </div>
            ) : (
              <div className="grid">
                {visible.map((item, pos) => (
                  <div
                    key={item.path}
                    className="card glass-soft"
                    onClick={() => {
                      setPlaying(item.path);
                      setImagePos(pos);
                    }}
                  >
                    <div className="thumb">
                      <img src={convertFileSrc(item.path)} alt={item.name} />
                    </div>
                    <div className="card-title">{item.name}</div>
                  </div>
                ))}
                {visible.length === 0 && <Empty />}
              </div>
            ))}
        </section>
      </main>

      <footer className="playerbar glass">
        <div className="np">
          <div className="np-title">{current?.title || "未在播放"}</div>
          <div className="np-sub">
            {current ? (current.kind === "audio" ? current.artist || current.name : current.name) : ""}
          </div>
        </div>
        <div className="controls">
          <button className="btn" onClick={() => stepAudio(-1)}>
            上一首
          </button>
          <button className="btn accent" onClick={toggleAudio}>
            {isPlaying ? "暂停" : "播放"}
          </button>
          <button className="btn" onClick={() => stepAudio(1)}>
            下一首
          </button>
          <button className="btn" onClick={stopAudio}>
            停止
          </button>
        </div>
        <div className="progress">
          <input
            type="range"
            min={0}
            max={Math.max(duration, 0.1)}
            step={0.1}
            value={seeking ? seekPos : Math.min(position, duration || 0)}
            onPointerDown={() => {
              seekingRef.current = true;
              setSeeking(true);
              seekPosRef.current = position;
              setSeekPos(position);
            }}
            onChange={(e) => {
              const v = Number(e.target.value);
              seekPosRef.current = v;
              setSeekPos(v);
              if (!seekingRef.current) seekTo(v);
            }}
            onPointerUp={() => {
              const v = seekPosRef.current;
              seekingRef.current = false;
              setSeeking(false);
              seekTo(v);
            }}
          />
          <div className="times">
            <span>{fmt(position)}</span>
            <span>{fmt(duration)}</span>
          </div>
        </div>
        <div className="extra">
          <button className="btn" onClick={() => seekTo(position - 10)}>
            -10s
          </button>
          <button className="btn" onClick={() => seekTo(position + 10)}>
            +10s
          </button>
          <input
            className="vol"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
          />
        </div>
      </footer>

      <audio
        ref={audioRef}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => stepAudio(1)}
      />
    </div>
  );
}

function VideoThumb({ path }: { path: string }) {
  const [ready, setReady] = useState(false);
  return (
    <div className="thumb video-thumb">
      {!ready && <span className="thumb-fallback">▶ 视频</span>}
      <video
        className="thumb-video"
        src={convertFileSrc(path)}
        preload="metadata"
        muted
        playsInline
        style={{ opacity: ready ? 1 : 0 }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          try {
            v.currentTime = Math.min(1, (v.duration || 2) / 2);
          } catch {
            /* ignore */
          }
        }}
        onSeeked={() => setReady(true)}
        onLoadedData={() => setReady(true)}
      />
    </div>
  );
}

function Empty() {
  return (
    <div className="empty">
      <div>这里还没有媒体文件</div>
      <div className="empty-sub">点击左侧“添加文件夹”导入音乐、视频和图片</div>
    </div>
  );
}
