'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface BannerMediaProps {
  /** Imagem estática (sempre usada como poster/fallback quando informada). */
  image?: string;
  /** Vídeo em loop opcional (oculto quando o usuário prefere menos movimento). */
  video?: string;
  /** Usa textura mineral de basalto existente sem inventar novos arquivos de imagem/vídeo. */
  textureOnly?: boolean;
  position?: string;
}

/**
 * Camada de fundo para banners escuros: foto, vídeo em loop ou textura basalto + scrim
 * à esquerda garantindo contraste >= 10:1 (DESIGN.md §2.2, §4, §6).
 * Inclui controle discreto de pausa para vídeos > 5s (WCAG 2.2.2) e pausa automática em aba oculta.
 */
export function BannerMedia({
  image,
  video,
  textureOnly = false,
  position = 'right center',
}: BannerMediaProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [pausedByUser, setPausedByUser] = useState(false);

  useEffect(() => {
    if (!video) return;

    const handleVisibility = () => {
      const el = videoRef.current;
      if (!el) return;
      if (document.hidden) {
        el.pause();
      } else if (!pausedByUser) {
        el.play().catch(() => {
          // Navegador pode bloquear autoplay sem interação — imagem poster cobre.
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [video, pausedByUser]);

  const handleTogglePlayback = () => {
    const el = videoRef.current;
    if (!el) return;
    if (pausedByUser || el.paused) {
      setPausedByUser(false);
      el.play().catch(() => {});
    } else {
      setPausedByUser(true);
      el.pause();
    }
  };

  return (
    <>
      {textureOnly || !image ? (
        <span className="media-banner__texture" aria-hidden="true" />
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={image}
          alt=""
          aria-hidden="true"
          className="media-banner__media"
          style={{ objectPosition: position }}
          loading="lazy"
          decoding="async"
        />
      )}

      {video && !textureOnly && (
        <>
          <video
            ref={videoRef}
            className="media-banner__media ambient-loop-video"
            style={{ objectPosition: position }}
            src={video}
            poster={image}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={handleTogglePlayback}
            aria-pressed={pausedByUser}
            aria-label={pausedByUser ? 'Reproduzir vídeo de fundo' : 'Pausar vídeo de fundo'}
            title={pausedByUser ? 'Reproduzir vídeo de fundo' : 'Pausar vídeo de fundo'}
            className="ambient-loop-video absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-lg bg-rail-surface/85 border border-rail-border-strong px-2.5 py-1.5 text-[11px] font-medium text-rail-text-secondary hover:text-text-on-solid hover:bg-rail-raised transition-colors backdrop-blur-sm"
          >
            {pausedByUser ? (
              <Play className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Pause className="h-3 w-3" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{pausedByUser ? 'Reproduzir' : 'Pausar fundo'}</span>
          </button>
        </>
      )}

      <span className="media-banner__scrim" aria-hidden="true" />
    </>
  );
}
