import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useMediaQuery } from '@mui/material';
import { Link, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { toggleMotion, useMotionPreference } from '../../hooks/useMotionPreference';
import { DrugSearch } from './DrugSearch';
import aspirinImage from '../../assets/aspirin.svg';
import './narrative.css';

function AspirinDrawing() {
  const [unavailable, setUnavailable] = useState(false);
  return unavailable ? <span role="status">Drawing unavailable</span> : (
    <img
      src={aspirinImage}
      width={180}
      height={95}
      alt="Chemical structure of Aspirin"
      onError={() => setUnavailable(true)}
    />
  );
}

const chapters = [
  {
    name: 'FDA product lookup',
    word: 'MEDICINES',
    title: 'Compare products.',
    copy: 'Check FDA records and compare pharmacy acquisition costs for the same strength.',
  },
  {
    name: 'The structure',
    word: 'STRUCTURE',
    title: 'Look beneath\nthe surface.',
    copy: 'Every molecule has a signature. Start with a structure and see what makes it distinct.',
  },
  {
    name: 'The discovery',
    word: 'DISCOVERY',
    title: 'Follow the\nconnections.',
    copy: 'Explore related compounds through Morgan fingerprints and Tanimoto similarity. A starting point for research.',
  },
  {
    name: 'The comparison',
    word: 'PERSPECTIVE',
    title: 'Put the details\nside by side.',
    copy: 'Inspect structures and molecular properties. Refine your search, compare candidates, and export your findings.',
  },
  {
    name: 'Your next step',
    word: 'YOUR MOVE',
    title: 'Curiosity,\nmeet chemistry.',
    copy: 'Your next question starts here. Open the research workspace and explore a compound of your own.',
  },
];

function moveToChapter(section: HTMLElement, index: number, behavior: ScrollBehavior) {
  const header = document.querySelector('header')?.getBoundingClientRect().height ?? 68;
  const start = section.getBoundingClientRect().top + window.scrollY - header;
  const distance = section.offsetHeight - window.innerHeight + header;
  const fraction = index === 0 ? 0 : (index + 0.15) / chapters.length;
  window.scrollTo({ top: Math.max(0, start + distance * fraction), behavior });
}

export function ScrollNarrative() {
  const navigate = useNavigate();
  const root = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [active, setActive] = useState(0);
  const chapter = useRef(active);
  const preference = useMotionPreference();
  // Below this height a sticky stage would put the navigation outside the viewport.
  const compact = useMediaQuery('(max-height: 318px), (max-width: 579px) and (max-height: 460px)', { noSsr: true });
  const reduced = compact || preference.reduced;
  const [ready, setReady] = useState(false);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);

  // Maintain the chapter across motion changes even though the two layouts have
  // different scroll ranges. An ordinary chapter change must not interrupt scrolling.
  useLayoutEffect(() => {
    chapter.current = active;
  }, [active]);

  useLayoutEffect(() => {
    if (reduced) window.scrollTo({ top: 0, behavior: 'instant' });
    else if (root.current && chapter.current) moveToChapter(root.current, chapter.current, 'instant');
  }, [reduced]);

  useEffect(() => {
    setHeaderSlot(document.getElementById('narrative-header-controls'));
  }, []);

  useEffect(() => {
    const section = root.current,
      surface = canvas.current;
    if (!section || !surface) return;
    const header = document.querySelector('header');
    let disposed = false;
    let raf = 0;
    let progress = -1;
    let model: ReturnType<typeof import('./capsuleScene').createCapsuleScene> | undefined;
    const paint = () => {
      raf = 0;
      const bounds = section.getBoundingClientRect();
      const headerHeight = header?.getBoundingClientRect().height ?? 68;
      const backdrop = String(bounds.top <= headerHeight + 1 && bounds.bottom > headerHeight);
      if (header && header.dataset.pillBackdrop !== backdrop)
        header.dataset.pillBackdrop = backdrop;
      if (reduced) return;
      const distance = bounds.height - window.innerHeight + headerHeight;
      const p = Math.max(0, Math.min(1, (headerHeight - bounds.top) / Math.max(1, distance)));
      if (p === progress) return;
      progress = p;
      setActive(Math.min(chapters.length - 1, Math.floor(p * chapters.length)));
      section.style.setProperty('--journey', String(p));
      model?.update(p);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const resize = new ResizeObserver(() => {
      section.style.setProperty('--pill-header-height', (header?.offsetHeight ?? 68) + 'px');
      schedule();
    });
    if (header) resize.observe(header);
    resize.observe(section);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    paint();
    if (!reduced) {
      void import('./capsuleScene')
        .then(({ createCapsuleScene }) => {
          if (disposed) return;
          model = createCapsuleScene(surface);
          model.update(progress);
          setReady(true);
        })
        .catch(() => {
          // The static capsule and all five chapters remain available without WebGL.
          if (!disposed) setReady(false);
        });
    }
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      model?.dispose();
      header?.removeAttribute('data-pill-backdrop');
    };
  }, [reduced]);
  const enter = () => navigate('/search');
  const selectChapter = (index: number) => {
    if (reduced) {
      // Rotating into a compact layout can leave the new chapter behind the sticky header.
      window.scrollTo({ top: 0, behavior: 'instant' });
      setActive(index);
      return;
    }
    if (root.current) moveToChapter(root.current, index, 'smooth');
  };
  return (
    <>
      <section
        ref={root}
        className="pill-journey"
        data-motion={reduced ? 'reduced' : 'full'}
        aria-label="A closer look at molecular discovery"
      >
        <div className="pill-stage" data-chapter={active}>
          <div className="pill-stage-content">
            {headerSlot &&
              createPortal(
                <div className="pill-header-controls">
                  {!preference.system && !compact && (
                    <button
                      type="button"
                      className="pill-motion"
                      aria-label="Reduce motion"
                      title={preference.paused ? 'Restore motion' : 'Reduce motion'}
                      aria-pressed={preference.paused}
                      onClick={() => {
                        setReady(false);
                        toggleMotion();
                      }}
                    >
                      <span>Reduce motion</span>
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20">
                        <circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
                        <path fill="currentColor" d={preference.paused ? 'M8 6l6 4-6 4Z' : 'M7 6h2v8H7zm4 0h2v8h-2z'} />
                      </svg>
                    </button>
                  )}
                  <button type="button" onClick={enter}>
                    Skip intro <span aria-hidden="true">↗</span>
                  </button>
                </div>,
                headerSlot
              )}
            <div className="pill-word" aria-hidden="true" key={active}>
              {chapters[active].word}
            </div>
            <div className="pill-orbit" aria-hidden="true" />
            <div
              className="pill-visual"
              aria-label="Three-dimensional pearl and teal capsule"
              role="img"
            >
              <canvas
                ref={canvas}
                className={ready && !reduced ? 'is-ready' : ''}
                aria-hidden="true"
              />
              {(!ready || reduced) && (
                <div className="pill-fallback" aria-hidden="true">
                  <i>CHEM / 01</i>
                  <i />
                </div>
              )}
              <div className="pill-specimen" aria-hidden="true">
                <span>FIG. 01</span>
                <span>Capsule model</span>
              </div>
            </div>
            <div className="pill-copy-wrap">
              {chapters.map((chapter, index) => (
                <article
                  key={chapter.name}
                  className={`pill-copy ${active === index ? 'is-active' : ''}`}
                  aria-hidden={active !== index}
                  inert={active !== index}
                >
                  <div className="pill-eyebrow">
                    <span className="pill-dot" /> {String(index + 1).padStart(2, '0')} /{' '}
                    {chapter.name}
                  </div>
                  {index === 0 ? (
                    <h1>
                      Compare <em>products.</em>
                    </h1>
                  ) : (
                    <h2>{chapter.title}</h2>
                  )}
                  <p>{chapter.copy}</p>
                  {index === 0 && <DrugSearch />}
                  {index === 4 && (
                    <button className="pill-action" type="button" onClick={enter}>
                      Explore Compounds <span aria-hidden="true">↗</span>
                    </button>
                  )}
                  {index === 4 && (
                    <Link className="pill-text-link pill-fda" to="/alternatives">
                      Look up FDA products <span aria-hidden="true">↗</span>
                    </Link>
                  )}
                  {index === 1 && active === 1 && (
                    <div className="pill-structure">
                      <AspirinDrawing />
                      <span>
                        ASPIRIN
                        <br />
                        RDKit structure from SMILES
                      </span>
                    </div>
                  )}
                  {index === 2 && (
                    <Link
                      className="pill-text-link"
                      to="/results?query=Aspirin&type=name"
                      tabIndex={active === index ? 0 : -1}
                    >
                      Explore the aspirin neighborhood <span aria-hidden="true">↗</span>
                    </Link>
                  )}
                  {index === 3 && (
                    <div className="pill-property-labels">
                      <span>STRUCTURE</span>
                      <span>MW</span>
                      <span>logP</span>
                      <span>SIMILARITY</span>
                    </div>
                  )}
                </article>
              ))}
            </div>
            <div className="pill-bottomline">
              <div className="pill-scroll-cue">
                <span aria-hidden="true">{reduced ? '→' : '↓'}</span>
                <span>
                  {reduced ? 'CHAPTERS' : 'SCROLL TO TURN'}
                  <small>
                    {reduced ? 'Reduced motion enabled' : 'A new perspective with every scroll'}
                  </small>
                </span>
              </div>
              <nav className="pill-chapters" aria-label="Introduction chapters">
                {chapters.map((chapter, index) => (
                  <button
                    type="button"
                    key={chapter.name}
                    aria-label={`${String(index + 1).padStart(2, '0')} · ${chapter.name}`}
                    aria-current={active === index ? 'step' : undefined}
                    onClick={() => selectChapter(index)}
                  >
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <i />
                  </button>
                ))}
              </nav>
              <Link className="pill-research" to="/search">
                Explore structures <span aria-hidden="true">↗</span>
              </Link>
            </div>
            <div className="pill-progress" aria-hidden="true" />
          </div>
        </div>
      </section>
      <div className="pill-endnote">
        Structural similarity does not establish clinical interchangeability.{' '}
        <Link to="/alternatives">View FDA records ↗</Link>
      </div>
    </>
  );
}
