import React, { useEffect, useRef, useState, useCallback } from 'react';
import gsap from 'gsap';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import styles from './LoginShowcaseSlider.module.css';

const TITLES = [
  'Neo Forge Towers',
  'Arcadian Complex',
  'Shadowline Spire',
  'Echo Nexus Habitat',
  'Cascade Enclave',
  'Prism Sector',
  'Iron Eden Colony',
  'Neo Forge Towers',
  'Arcadian Complex',
];

const TOTAL_SLIDES = 7;

export const LoginShowcaseSlider: React.FC = () => {
  const [activeSlide, setActiveSlide] = useState(1);
  const [isPaused, setIsPaused] = useState(false);

  const currentIndexRef = useRef(1);
  const titlesContainerRef = useRef<HTMLDivElement>(null);
  const imgTopRef = useRef<HTMLDivElement>(null);
  const imgBottomRef = useRef<HTMLDivElement>(null);
  const isAnimatingRef = useRef(false);
  const autoplayTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Clean excess DOM image elements from containers
  const trimExcessImages = useCallback(() => {
    [imgTopRef.current, imgBottomRef.current].forEach((container) => {
      if (!container) return;
      const images = Array.from(container.querySelectorAll('img'));
      const excessCount = images.length - 4;
      if (excessCount > 0) {
        images.slice(0, excessCount).forEach((img) => {
          if (container.contains(img)) {
            container.removeChild(img);
          }
        });
      }
    });
  }, []);

  // Inject and animate dual-split images using GSAP
  const updateImages = useCallback((imageNumber: number) => {
    if (!imgTopRef.current || !imgBottomRef.current) return;

    const imgSrc = `/files/modular-slider/assets/img${imageNumber}.jpg`;
    const imgTop = document.createElement('img');
    const imgBottom = document.createElement('img');

    imgTop.src = imgSrc;
    imgBottom.src = imgSrc;
    imgTop.alt = `Architectural Slide ${imageNumber}`;
    imgBottom.alt = `Architectural Slide ${imageNumber}`;

    imgTop.style.clipPath = 'polygon(100% 0%, 100% 0%, 100% 100%, 100% 100%)';
    imgBottom.style.clipPath = 'polygon(100% 0%, 100% 0%, 100% 100%, 100% 100%)';
    imgTop.style.transform = 'scale(2)';
    imgBottom.style.transform = 'scale(2)';

    imgTopRef.current.appendChild(imgTop);
    imgBottomRef.current.appendChild(imgBottom);

    gsap.to([imgTop, imgBottom], {
      clipPath: 'polygon(100% 0%, 0% 0%, 0% 100%, 100% 100%)',
      transform: 'scale(1)',
      duration: 2,
      ease: 'power4.out',
      stagger: 0.15,
      onComplete: trimExcessImages,
    });
  }, [trimExcessImages]);

  // Execute transition to a target index
  const goToSlide = useCallback((targetIndex: number) => {
    if (isAnimatingRef.current) return;
    isAnimatingRef.current = true;

    currentIndexRef.current = targetIndex;
    setActiveSlide(targetIndex);

    if (titlesContainerRef.current) {
      gsap.to(titlesContainerRef.current, {
        x: `-${(targetIndex - 1) * 11.1111}%`,
        duration: 2,
        ease: 'power4.out',
        onStart: () => {
          updateImages(targetIndex + 1);
        },
        onComplete: () => {
          isAnimatingRef.current = false;
        },
      });
    } else {
      isAnimatingRef.current = false;
    }
  }, [updateImages]);

  const handleNext = useCallback(() => {
    let next = currentIndexRef.current + 1;
    if (next > TOTAL_SLIDES) {
      next = 1;
    }
    goToSlide(next);
  }, [goToSlide]);

  const handlePrev = useCallback(() => {
    let prev = currentIndexRef.current - 1;
    if (prev < 1) {
      prev = TOTAL_SLIDES;
    }
    goToSlide(prev);
  }, [goToSlide]);

  // Initial mount: load slide 1 (img2.jpg) matching script.js
  useEffect(() => {
    updateImages(2);
    setActiveSlide(1);
    if (titlesContainerRef.current) {
      gsap.set(titlesContainerRef.current, { x: '0%' });
    }
  }, [updateImages]);

  // Autoplay cycle with pause on hover
  useEffect(() => {
    if (isPaused) {
      if (autoplayTimerRef.current) clearInterval(autoplayTimerRef.current);
      return;
    }

    autoplayTimerRef.current = setInterval(() => {
      handleNext();
    }, 6000);

    return () => {
      if (autoplayTimerRef.current) clearInterval(autoplayTimerRef.current);
    };
  }, [isPaused, handleNext]);

  return (
    <div
      className={styles.sliderRoot}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onClick={(e) => {
        // Only trigger slider click if not clicking on explicit navigation controls
        const target = e.target as HTMLElement;
        if (!target.closest('button') && !target.closest(`.${styles.indicatorDot}`)) {
          handleNext();
        }
      }}
      title="Click anywhere to explore architectural projects"
    >
      {/* Background Architectural Grid */}
      <div className={styles.gridBackground} />
      <div className={styles.vignette} />

      {/* ── Top Header ── */}
      <div className={styles.sliderHeader}>
        <div className={styles.slideCounter}>
          0{activeSlide} / 0{TOTAL_SLIDES}
        </div>
      </div>

      {/* ── Main Architectural Showcase Stage ── */}
      <div className={styles.sliderStage}>
        {/* Animated Slide Titles */}
        <div ref={titlesContainerRef} className={styles.slideTitles}>
          {TITLES.map((title, index) => (
            <div
              key={`${title}-${index}`}
              className={`${styles.titleItem} ${index === activeSlide ? styles.active : ''}`}
            >
              <h1>{title}</h1>
            </div>
          ))}
        </div>

        {/* Central Dual-Split Image Viewer */}
        <div className={styles.slideImages}>
          <div ref={imgTopRef} className={styles.imgTop} />
          <div ref={imgBottomRef} className={styles.imgBottom} />
        </div>
      </div>

      {/* ── Bottom Controls & Indicators ── */}
      <div className={styles.sliderFooter}>
        <div className={styles.navigationGroup}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handlePrev();
            }}
            className={styles.navButton}
            aria-label="Previous Project Slide"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
            className={styles.navButton}
            aria-label="Next Project Slide"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {/* Dots Indicator */}
          <div className={styles.slideIndicators}>
            {Array.from({ length: TOTAL_SLIDES }).map((_, i) => {
              const slideNum = i + 1;
              return (
                <div
                  key={slideNum}
                  onClick={(e) => {
                    e.stopPropagation();
                    goToSlide(slideNum);
                  }}
                  className={`${styles.indicatorDot} ${
                    activeSlide === slideNum ? styles.activeDot : ''
                  }`}
                  title={`Go to project 0${slideNum}`}
                />
              );
            })}
          </div>
        </div>

        <div className={styles.interactionHint}>
          <span className="w-1.5 h-1.5 rounded-full bg-purple-secondary animate-ping inline-block" />
          <span>Click to advance • Portfolio Showcase</span>
        </div>
      </div>
    </div>
  );
};

