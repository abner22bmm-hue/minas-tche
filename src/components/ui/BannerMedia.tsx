'use client';

import React from 'react';

interface BannerMediaProps {
  /** Imagem estática (sempre usada como poster/fallback). */
  image: string;
  /** Vídeo em loop opcional (oculto quando o usuário prefere menos movimento). */
  video?: string;
  position?: string;
}

/**
 * Camada de fundo para banners escuros: foto ou vídeo à direita + scrim à esquerda,
 * garantindo contraste do texto (DESIGN.md §2.2, §6).
 */
export function BannerMedia({ image, video, position = 'right center' }: BannerMediaProps) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={image}
        alt=""
        aria-hidden="true"
        className="media-banner__media"
        style={{ objectPosition: position }}
        loading="lazy"
        decoding="async"
      />
      {video && (
        <video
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
      )}
      <span className="media-banner__scrim" aria-hidden="true" />
    </>
  );
}
