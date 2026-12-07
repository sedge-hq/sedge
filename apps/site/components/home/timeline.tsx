'use client';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Glyph } from './glyph';

const TICK = 100;

/**
 * Plays a short scene: `at` is when each step begins, in milliseconds, and `step` is how many have.
 * The clock runs only while the scene is on screen and not paused, and stops at the last step, or,
 * with `loop` (the length of one round, in milliseconds), starts again from the first. With reduced
 * motion it shows the finished scene at once.
 */
export function useTimeline(at: ReadonlyArray<number>, loop?: number) {
    const ref = useRef<HTMLDivElement>(null);
    const elapsed = useRef(0);
    const [step, setStep] = useState(0);
    const [playing, setPlaying] = useState(true);
    const [visible, setVisible] = useState(false);
    const [still, setStill] = useState(false);
    const done = !loop && step === at.length;

    useEffect(() => {
        const query = matchMedia('(prefers-reduced-motion: reduce)');
        const read = () => setStill(query.matches);
        read();
        query.addEventListener('change', read);
        return () => query.removeEventListener('change', read);
    }, []);

    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        // Most of it on screen, or most of the screen full of it.
        const observer = new IntersectionObserver(
            ([entry]) =>
                setVisible(
                    !!entry &&
                        (entry.intersectionRatio >= 0.6 ||
                            entry.intersectionRect.height >= innerHeight * 0.6),
                ),
            { threshold: [0, 0.2, 0.4, 0.5, 0.6, 0.7] },
        );
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (still || done || !playing || !visible) return;
        const timer = setInterval(() => {
            if (document.hidden) return;
            elapsed.current += TICK;
            if (loop && elapsed.current >= loop) elapsed.current = 0;
            setStep(at.filter((time) => time <= elapsed.current).length);
        }, TICK);
        return () => clearInterval(timer);
    }, [at, loop, still, done, playing, visible]);

    const replay = useCallback(() => {
        elapsed.current = 0;
        setStep(0);
        setPlaying(true);
    }, []);

    return {
        ref,
        step: still ? at.length : step,
        still,
        done: still || done,
        playing,
        toggle: useCallback(() => setPlaying((p) => !p), []),
        replay,
    };
}

/** Opens its own height, so what follows moves with it instead of jumping. */
export function Reveal({
    show,
    children,
    className = '',
}: {
    show: boolean;
    children: ReactNode;
    className?: string;
}) {
    return (
        <div className={`hd-reveal ${className}`} data-show={show || undefined}>
            <div>{children}</div>
        </div>
    );
}

/** Pause while it plays, Replay once it has: an icon over the scene's corner (`.hd-playback`). */
export function Playback({
    scene,
    label,
}: {
    scene: Pick<ReturnType<typeof useTimeline>, 'still' | 'done' | 'playing' | 'toggle' | 'replay'>;
    label: string;
}) {
    if (scene.still) return null;
    const [icon, words] = scene.done
        ? (['replay', 'Replay'] as const)
        : scene.playing
          ? (['pause', 'Pause'] as const)
          : (['play', 'Play'] as const);
    return (
        <button
            type="button"
            onClick={scene.done ? scene.replay : scene.toggle}
            aria-label={`${words} ${label}`}
            title={words}
            className="hd-playback"
        >
            <Glyph name={icon} />
        </button>
    );
}
