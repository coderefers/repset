# Form Check

A free workout form checker that runs in your browser. It counts your reps, scores each one out of 100 and explains what to fix.

**Open the app: https://coderefers.github.io/repset/**

## What it does

- **Go live:** tracks you through the camera, counts reps and speaks short corrections.
- **Upload a video:** checks a clip of up to 60 seconds frame by frame.
- **Slow motion:** replays each rep and stops to explain the main thing to fix.
- **Skeleton check:** drag a misplaced joint and the scores update.
- **Workout summary:** average score, best rep, what to fix first and a tip for next time.

Exercises: squat, plus deadlift, bench press, overhead press, pull-up, push-up, bicep curl and row in beta.

## How to use it

1. Pick an exercise and enter your height.
2. Prop up your phone at hip height with your whole body in the picture.
3. Choose **Start camera** or **Choose a video**.

The first visit downloads up to about 55 MB, so use Wi-Fi.

## Privacy

Tracking happens on your own device. Videos are not uploaded, and the page blocks connections to other sites.

## Good to know

Scores are estimates from one camera, based on common coaching guides. They are not medical advice. The app cannot see whether your lower back is rounded.

## Run it on your computer

Run `python -m http.server` in this folder, then open http://localhost:8000. Opening `index.html` directly does not work.

## Credits

The code is under the MIT license (see `LICENSE`). Body tracking uses [MediaPipe](https://github.com/google-ai-edge/mediapipe) by Google under Apache 2.0 (see `vendor/`). The Urbanist font has its own license (see `fonts/LICENSE`).
