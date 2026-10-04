import React from 'react';
import {AbsoluteFill, Img, staticFile} from 'remotion';
import type {SocialArtElement, SocialArtInput} from '../types.js';

type SocialArtPalette = {
  base: string;
  glow: string;
  accent: string;
};

const headingFontFamily = '"TDDR Noto Serif Display", "Noto Serif Display", Georgia, serif';
const bodyFontFamily = '"TDDR Noto Sans", "Noto Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

const fontFaces = `
@font-face { font-family: "TDDR Noto Serif Display"; src: url("${staticFile('fonts/NotoSerifDisplay-SemiBold.ttf')}") format("truetype"); font-weight: 600; font-style: normal; font-display: swap; }
@font-face { font-family: "TDDR Noto Serif Display"; src: url("${staticFile('fonts/NotoSerifDisplay-Bold.ttf')}") format("truetype"); font-weight: 700; font-style: normal; font-display: swap; }
@font-face { font-family: "TDDR Noto Sans"; src: url("${staticFile('fonts/NotoSans-Medium.ttf')}") format("truetype"); font-weight: 500; font-style: normal; font-display: swap; }
@font-face { font-family: "TDDR Noto Sans"; src: url("${staticFile('fonts/NotoSans-SemiBold.ttf')}") format("truetype"); font-weight: 600; font-style: normal; font-display: swap; }
@font-face { font-family: "TDDR Noto Sans"; src: url("${staticFile('fonts/NotoSans-Bold.ttf')}") format("truetype"); font-weight: 700; font-style: normal; font-display: swap; }
@font-face { font-family: "TDDR Noto Sans"; src: url("${staticFile('fonts/NotoSans-ExtraBold.ttf')}") format("truetype"); font-weight: 800; font-style: normal; font-display: swap; }
`;

const normalizeText = (value: string | undefined, fallback: string) => {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim();
  return normalized || fallback;
};

const scaledFontSize = (text: string, base: number, min: number, comfortableLength: number, pressure = 0.52) => {
  const overflow = Math.max(0, text.length - comfortableLength);
  return Math.max(min, Math.round(base - overflow * pressure));
};

const narrativePalettes: SocialArtPalette[] = [
  {
    base: 'linear-gradient(150deg, #151515 0%, #19352c 47%, #5c3159 100%)',
    glow: 'radial-gradient(circle at 18% 18%, rgba(245,213,111,0.48) 0, transparent 23%), radial-gradient(circle at 76% 30%, rgba(151,216,184,0.24) 0, transparent 24%)',
    accent: '#f5d56f',
  },
  {
    base: 'linear-gradient(160deg, #0d1413 0%, #1f4338 48%, #6c542b 100%)',
    glow: 'radial-gradient(circle at 82% 18%, rgba(245,213,111,0.40) 0, transparent 21%), radial-gradient(circle at 20% 78%, rgba(185,221,204,0.22) 0, transparent 26%)',
    accent: '#d8c06a',
  },
  {
    base: 'linear-gradient(145deg, #111318 0%, #283746 44%, #172018 100%)',
    glow: 'radial-gradient(circle at 22% 70%, rgba(126,178,147,0.34) 0, transparent 25%), radial-gradient(circle at 78% 20%, rgba(245,213,111,0.28) 0, transparent 18%)',
    accent: '#9fd1b4',
  },
  {
    base: 'linear-gradient(155deg, #17120f 0%, #352616 43%, #18352f 100%)',
    glow: 'radial-gradient(circle at 72% 74%, rgba(245,213,111,0.38) 0, transparent 24%), radial-gradient(circle at 18% 24%, rgba(255,250,240,0.16) 0, transparent 18%)',
    accent: '#f0bd65',
  },
  {
    base: 'linear-gradient(160deg, #101416 0%, #213530 48%, #251b30 100%)',
    glow: 'radial-gradient(circle at 24% 24%, rgba(185,221,204,0.30) 0, transparent 22%), radial-gradient(circle at 86% 76%, rgba(245,213,111,0.26) 0, transparent 24%)',
    accent: '#b9ddcc',
  },
  {
    base: 'linear-gradient(150deg, #120f13 0%, #342443 45%, #19352c 100%)',
    glow: 'radial-gradient(circle at 76% 20%, rgba(245,213,111,0.32) 0, transparent 20%), radial-gradient(circle at 24% 74%, rgba(151,216,184,0.28) 0, transparent 25%)',
    accent: '#d4b7f0',
  },
];

const elementPalettes: Record<SocialArtElement, SocialArtPalette[]> = {
  fire: [
    {
      base: 'linear-gradient(150deg, #1b0c0a 0%, #6e2417 48%, #d79a3a 100%)',
      glow: 'radial-gradient(circle at 20% 18%, rgba(255,196,92,0.48) 0, transparent 24%), radial-gradient(circle at 78% 34%, rgba(220,75,46,0.28) 0, transparent 28%)',
      accent: '#f5b85f',
    },
    {
      base: 'linear-gradient(155deg, #180b11 0%, #7b2d23 46%, #b77a2e 100%)',
      glow: 'radial-gradient(circle at 76% 22%, rgba(255,225,142,0.40) 0, transparent 22%), radial-gradient(circle at 18% 76%, rgba(232,92,51,0.28) 0, transparent 26%)',
      accent: '#e9a24c',
    },
  ],
  earth: [
    {
      base: 'linear-gradient(155deg, #0d130d 0%, #2f452a 48%, #8a6b3a 100%)',
      glow: 'radial-gradient(circle at 18% 20%, rgba(190,157,91,0.42) 0, transparent 24%), radial-gradient(circle at 78% 78%, rgba(118,151,93,0.30) 0, transparent 28%)',
      accent: '#c2a15d',
    },
    {
      base: 'linear-gradient(150deg, #11100c 0%, #43512e 46%, #705138 100%)',
      glow: 'radial-gradient(circle at 80% 18%, rgba(207,177,111,0.36) 0, transparent 22%), radial-gradient(circle at 22% 76%, rgba(118,151,93,0.28) 0, transparent 28%)',
      accent: '#b48b52',
    },
  ],
  air: [
    {
      base: 'linear-gradient(150deg, #111827 0%, #455b82 48%, #b8a5d9 100%)',
      glow: 'radial-gradient(circle at 18% 22%, rgba(210,225,255,0.36) 0, transparent 25%), radial-gradient(circle at 78% 30%, rgba(185,164,225,0.34) 0, transparent 28%)',
      accent: '#c7d9ff',
    },
    {
      base: 'linear-gradient(160deg, #101523 0%, #506783 46%, #8f87b8 100%)',
      glow: 'radial-gradient(circle at 72% 18%, rgba(235,240,255,0.34) 0, transparent 22%), radial-gradient(circle at 20% 80%, rgba(167,196,232,0.28) 0, transparent 26%)',
      accent: '#b7c9f0',
    },
  ],
  water: [
    {
      base: 'linear-gradient(155deg, #07131f 0%, #113f54 48%, #4b2f74 100%)',
      glow: 'radial-gradient(circle at 20% 20%, rgba(95,199,187,0.34) 0, transparent 24%), radial-gradient(circle at 78% 74%, rgba(149,104,214,0.32) 0, transparent 28%)',
      accent: '#77d6c8',
    },
    {
      base: 'linear-gradient(150deg, #090f22 0%, #16415c 45%, #0e6a64 100%)',
      glow: 'radial-gradient(circle at 76% 22%, rgba(122,221,211,0.32) 0, transparent 22%), radial-gradient(circle at 22% 78%, rgba(156,118,226,0.28) 0, transparent 28%)',
      accent: '#89e0d4',
    },
  ],
};

export const SocialArtCover: React.FC<SocialArtInput & {format?: 'square' | 'vertical' | 'portrait'}> = (input) => {
  const format = input.format || 'vertical';
  const isSquare = 'square' === format;
  const isPortrait = 'portrait' === format;
  const isNarrative = isPortrait && 'narrative' === input.layout;
  const slideIndex = Math.max(0, Number(input.slideIndex || 0));
  const slideCount = Math.max(1, Number(input.slideCount || 1));
  const element = input.element && elementPalettes[input.element] ? input.element : undefined;
  const palettes = element ? elementPalettes[element] : narrativePalettes;
  const palette = palettes[slideIndex % palettes.length];
  const fullTitle = normalizeText(input.title, 'Céu do momento');
  const fullSubtitle = normalizeText(input.subtitle, '');
  const fullBadge = normalizeText(input.badge, 'Astrologia');
  const fullBrand = normalizeText(input.brand, 'Toque de Despertar');
  const titleFontSize = isNarrative
    ? scaledFontSize(fullTitle, 82, 54, 66, 0.58)
    : scaledFontSize(fullTitle, isSquare ? 72 : isPortrait ? 82 : 92, isSquare ? 48 : 56, isSquare ? 74 : 82, 0.56);
  const subtitleFontSize = isNarrative
    ? scaledFontSize(fullSubtitle, 46, 29, 150, 0.16)
    : scaledFontSize(fullSubtitle, isSquare ? 42 : isPortrait ? 46 : 52, isSquare ? 28 : 31, isSquare ? 112 : 126, 0.18);

  if (isNarrative) {
    return (
      <AbsoluteFill
        style={{
          background: '#11130f',
          color: '#fffaf0',
          overflow: 'hidden',
          fontFamily: bodyFontFamily,
        }}
      >
        <style>{fontFaces}</style>
        <AbsoluteFill>
          <Img
            src={input.baseImageUrl}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: `${18 + (slideIndex % 4) * 22}% ${20 + (slideIndex % 3) * 18}%`,
              filter: `saturate(${0.74 + (slideIndex % 3) * 0.08}) contrast(1.02) brightness(${0.68 + (slideIndex % 2) * 0.05})`,
              transform: `scale(${1.08 + (slideIndex % 3) * 0.04})`,
            }}
          />
        </AbsoluteFill>
        <AbsoluteFill
          style={{
            background: palette.base,
            opacity: 0.66,
            mixBlendMode: 'multiply',
          }}
        />
        <AbsoluteFill
          style={{
            background: palette.glow,
            opacity: 0.82,
            mixBlendMode: 'screen',
          }}
        />
        <AbsoluteFill
          style={{
            background:
              'linear-gradient(180deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.16) 42%, rgba(0,0,0,0.44) 100%)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            width: 520,
            height: 520,
            borderRadius: 999,
            left: -110 + (slideIndex % 3) * 72,
            top: 104 + (slideIndex % 2) * 94,
            background: palette.accent,
            opacity: 0.12,
            filter: 'blur(18px)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            width: 420,
            height: 420,
            borderRadius: 999,
            right: -90 + (slideIndex % 2) * 60,
            bottom: 150 + (slideIndex % 3) * 48,
            border: '2px solid rgba(255,250,240,0.12)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: 72,
            left: 72,
            right: 72,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            color: '#fffaf0',
            fontWeight: 800,
            letterSpacing: 0,
            textTransform: 'uppercase',
            fontSize: 26,
          }}
        >
          <span>{fullBrand}</span>
          <span>{String(slideIndex + 1).padStart(2, '0')}/{String(slideCount).padStart(2, '0')}</span>
        </div>
        <div
          style={{
            position: 'absolute',
            left: 78,
            right: 78,
            top: 232,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              borderRadius: 999,
              padding: '12px 20px 11px',
              background: 'rgba(15,18,14,0.36)',
              border: '1px solid rgba(255,250,240,0.22)',
              color: '#fffaf0',
              fontSize: 24,
              fontWeight: 800,
              letterSpacing: 0,
              textTransform: 'uppercase',
            }}
          >
            {fullBadge}
          </div>
          <div
            style={{
              width: 124,
              height: 13,
              background: palette.accent,
              marginTop: 72,
              marginBottom: 38,
            }}
          />
          <div
            style={{
              color: '#fffaf0',
              fontFamily: headingFontFamily,
              fontSize: titleFontSize,
              lineHeight: 1.02,
              fontWeight: 700,
              letterSpacing: 0,
              textShadow: '0 10px 34px rgba(0,0,0,0.48)',
              textWrap: 'balance',
            }}
          >
            {fullTitle}
          </div>
          {fullSubtitle ? (
            <div
              style={{
                marginTop: 42,
                color: '#f3eee2',
                fontSize: subtitleFontSize,
                lineHeight: 1.18,
                fontWeight: 600,
                letterSpacing: 0,
                textShadow: '0 8px 28px rgba(0,0,0,0.48)',
              }}
            >
              {fullSubtitle}
            </div>
          ) : null}
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill
      style={{
        background: '#11130f',
        color: '#fffaf0',
        overflow: 'hidden',
        fontFamily: bodyFontFamily,
      }}
    >
      <style>{fontFaces}</style>
      <AbsoluteFill>
        <Img
          src={input.baseImageUrl}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            filter: 'saturate(0.92) contrast(1.04)',
          }}
        />
      </AbsoluteFill>

      <AbsoluteFill
        style={{
          background: isSquare
            ? 'linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.35) 42%, rgba(0,0,0,0.88) 100%)'
            : 'linear-gradient(180deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.34) 45%, rgba(0,0,0,0.91) 100%)',
        }}
      />

      <AbsoluteFill
        style={{
          background: palette.base,
          mixBlendMode: 'multiply',
          opacity: 0.28,
        }}
      />

      <AbsoluteFill
        style={{
          background:
            palette.glow,
          mixBlendMode: 'screen',
          opacity: 0.72,
        }}
      />

      <div
        style={{
          position: 'absolute',
          top: isSquare ? 58 : isPortrait ? 72 : 92,
          left: isSquare ? 64 : 72,
          right: isSquare ? 64 : 72,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 24,
        }}
      >
        <div
          style={{
            border: '2px solid rgba(255,250,240,0.76)',
            borderRadius: 999,
            padding: '13px 22px 12px',
            color: '#fffaf0',
            fontSize: isSquare ? 25 : isPortrait ? 27 : 29,
            fontWeight: 700,
            letterSpacing: 0,
            textTransform: 'uppercase',
            background: 'rgba(15,18,14,0.34)',
          }}
        >
          {fullBadge}
        </div>
        <div
          style={{
            color: '#fffaf0',
            fontSize: isSquare ? 24 : isPortrait ? 26 : 28,
            fontWeight: 800,
            letterSpacing: 0,
            textShadow: '0 4px 18px rgba(0,0,0,0.45)',
            textAlign: 'right',
          }}
        >
          {fullBrand}
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          left: isSquare ? 68 : 76,
          right: isSquare ? 64 : 76,
          bottom: isSquare ? 88 : isPortrait ? 110 : 146,
        }}
      >
        <div
          style={{
            width: isSquare ? 118 : isPortrait ? 124 : 132,
            height: isSquare ? 12 : isPortrait ? 13 : 14,
            background: palette.accent,
            marginBottom: isSquare ? 34 : isPortrait ? 38 : 42,
          }}
        />
        <div
          style={{
            color: '#fffaf0',
            fontFamily: headingFontFamily,
            fontSize: titleFontSize,
            lineHeight: 0.98,
            fontWeight: 700,
            letterSpacing: 0,
            textShadow: '0 10px 34px rgba(0,0,0,0.58)',
            maxWidth: isSquare ? 900 : 880,
            textWrap: 'balance',
          }}
        >
          {fullTitle}
        </div>
        {fullSubtitle ? (
          <div
            style={{
              marginTop: isSquare ? 26 : isPortrait ? 30 : 34,
              color: '#f3eee2',
              fontSize: subtitleFontSize,
              lineHeight: 1.08,
              fontWeight: 600,
              letterSpacing: 0,
              textShadow: '0 8px 28px rgba(0,0,0,0.58)',
              maxWidth: isSquare ? 820 : 840,
              textWrap: 'balance',
            }}
          >
            {fullSubtitle}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
