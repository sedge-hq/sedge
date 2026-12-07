---
title: App gallery
description: Apps sedge made from one prompt each, with the prompts, so you can see how far an app can go.
---

An [app](./apps.md) isn't limited to lists and forms. It's a whole web page: it can draw on a canvas
or in SVG, animate, make sound with Web Audio, take drags and keys, and keep what you do in its
records. Each app here was made by sedge from the one prompt under it, in a plain chat, and used as
it came. Ask for something like it and you'll get your own version, not a copy.

## Making music

> Build me a DJ console app: two decks with spinning jog wheels, EQ knobs, channel faders and a
> crossfader, play/cue buttons and a BPM display. It should feel like real hardware and actually
> make sound.

![Phase, a DJ console: two decks with jog wheels, three-band EQ, channel faders and a crossfader](./screenshots/app-phase-console.png)

> Build me a synthesizer app I can play with my computer keyboard (A to K for the notes, Z/X for
> octave): a two-octave on-screen keyboard that lights up, an oscilloscope that draws the live
> waveform, a waveform picker, ADSR sliders and a filter cutoff knob. Make it look like a piece of
> boutique hardware.

![Alder 24, a synthesizer: a live oscilloscope, waveform picker, envelope and filter, and a two-octave keyboard](./screenshots/app-synth.png)

## Learning

Practice apps keep your results in their records, so they can show you getting better and sedge
can read them when you ask how you're doing.

> I'm learning jazz piano. Make me a practice app: ear training for chord qualities (maj7, m7, 7,
> m7b5, dim7) where it plays a chord and I guess, a ii-V-I trainer through all 12 keys with a
> keyboard that shows the voicing as it plays, and a score history so I can see I'm getting better.

![Jazz Practice Room: name a seventh chord by ear, then a ii–V–I on a keyboard through all twelve keys](./screenshots/app-jazz.png)

> I'm learning guitar. Build me a practice app: an interactive fretboard that shows the scale or
> chord I pick with the notes named, a metronome with accents I can set, a chord-change trainer that
> times how fast I switch between two chords and keeps my best times, and reference tones for tuning
> each string.

![Guitar Practice: a fretboard showing C major with the roots filled, a metronome, a chord-change timer and tuning tones](./screenshots/app-guitar.png)

> I'm learning maths: calculus and linear algebra. Make me an app where I can type a function and
> see it graphed with its derivative live, drag a slider for a parameter and watch the curve change,
> drag the entries of a 2x2 matrix and see how it transforms a grid, and practise problems that check
> each step of my working.

![Maths Lab: sin(a·x) graphed with its derivative, a slider for a, and a grid a matrix transforms](./screenshots/app-maths.png)

> I'm learning chess alongside jazz. Make me an app for it: a board where I can solve tactics puzzles
> (mate in 1 and 2, forks, pins) with hints and a streak, and an openings trainer where I pick an
> opening (Italian, Sicilian Najdorf, Queen's Gambit, London, Caro-Kann) and play its main line move
> by move from either side, with the idea behind each move explained. Drag pieces to move, check
> legality, show the last move and the arrows of the plan. Keep my puzzle results and which openings
> I've mastered.

![Chess Practice Room: a back-rank mate-in-one puzzle with hints, a move list and a practice ledger](./screenshots/app-chess.png)

The jazz and chess apps were made in a [project](./desktop.md#what-it-does) for learning; the guitar
and maths ones in plain chats. Any chat can change any of them later: the tritone substitution drill
in the jazz app was asked for in another chat, and the chess board was made to fit from **Ask
sedge** beside it.

## Work that runs itself

An app can be where [workflows](./workflows.md) hand you work and pick it up again.

> Set up a dev kanban for me, end to end: a Kanban app with To do, Doing and Done columns where I
> drag cards between columns. A webhook signal called bugs that my bug tracker POSTs new issues to;
> every new issue becomes a card in To do, through a workflow. When I drag a card to Doing, a second
> workflow starts: an agent investigates the issue, writes a short diagnosis and fix plan onto the
> card, then moves the card to Done.

Sedge installed the webhook signal, asked for its token in a hidden field, made the board and both
workflows, and tested the whole path itself. Each issue posted to the webhook lands in To do; moving
it to Doing gets its diagnosis and fix plan written on it, and it moves to Done on its own.

![A development board: two new issues in To do, and a done one with the agent's diagnosis and fix plan](./screenshots/app-board.png)

## Your week

> Make me a mission control app for my week: a huge countdown to Friday 18:00, a radial ring of
> tasks done versus left that I can add tasks to and tick off, and a slowly drifting starfield behind
> it all. Space theme, but readable.

![Mission Control: a countdown to Friday evening and a ring of the week's tasks over a starfield](./screenshots/app-mission.png)

> Make a habit tracker: my habits as rows, a GitHub-style heatmap of the last 26 weeks for each one,
> a streak counter with a little flame that grows with the streak, and a big satisfying check-in
> button for today.

![Habit tracker: a 26-week heatmap per habit, streaks with a flame, and a check-in button](./screenshots/app-habits.png)

## Ask for more

The more you say about how it should feel, the more you get: "like real hardware", "a slowly
drifting starfield", "a big satisfying button". Name the parts you want to touch (knobs, drags,
keys), what it should remember, and what it should look like. Then keep going in **Ask sedge**
beside the app: "add a reverb knob", "make the heatmap a year", "track the openings I've mastered".

Sedge starts each app from a gallery of its own (a dashboard of gauges, a week planner, a
spreadsheet, a drum machine, a timeline, a drawing canvas, a live view of your agents) and the
helpers ui-sdk gives it for numbers, dates, colours and gestures. The [apps page](./apps.md) covers
what an app can read, do and remember.
