import argparse
import csv
import re
import subprocess
from decimal import Decimal, InvalidOperation
from pathlib import Path


def seconds(value):
    try:
        time = Decimal(value)
    except InvalidOperation as error:
        raise argparse.ArgumentTypeError("expected seconds") from error
    if not time.is_finite() or time < 0:
        raise argparse.ArgumentTypeError("expected nonnegative finite seconds")
    return time


def frame_timestamps(log):
    scale = None
    for line in log.splitlines():
        if not line.startswith("[Parsed_showinfo_"):
            continue
        time_base = re.search(r"config in time_base: (\d+)/(\d+)", line)
        if time_base:
            numerator, denominator = map(Decimal, time_base.groups())
            scale = numerator / denominator
            time_base_text = f"{numerator}/{denominator}"
        frame = re.search(r"\bn:\s*\d+\s+pts:\s*(-?\d+)", line)
        if frame and scale is not None:
            ticks = int(frame[1])
            yield ticks * scale, ticks, time_base_text


def main():
    parser = argparse.ArgumentParser(description="Extract PNG frames with presentation timestamps.")
    parser.add_argument("video", type=Path)
    parser.add_argument("start", type=seconds, help="first video second to include")
    parser.add_argument("end", type=seconds, help="first video second to exclude")
    parser.add_argument("output", type=Path, help="new directory for frames and frames.csv")
    parser.add_argument("--step", type=seconds, default=Decimal(0), help="minimum seconds between sampled frames")
    args = parser.parse_args()
    video = args.video.resolve()
    if not video.is_file() or args.start >= args.end:
        parser.error("provide a local file and a range with START < END")

    window = f"gte(t,{args.start:f})*lt(t,{args.end:f})"
    if args.step:
        window += f"*(isnan(prev_selected_t)+gte(t-prev_selected_t,{args.step:f}))"
    filters = f"trim=end={int(args.end) + 1},select='{window}',showinfo"
    try:
        args.output.mkdir()
        result = subprocess.run(
            [
                "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "info",
                "-copyts", "-start_at_zero", "-ss", str(max(0, int(args.start) - 1)),
                "-i", str(video), "-map", "0:V:0", "-vf", filters,
                "-fps_mode", "passthrough", "-threads:v", "1", "frame-%06d.png",
            ],
            cwd=args.output,
            capture_output=True,
            text=True,
        )
    except OSError as error:
        parser.exit(1, f"{error}\n")
    if result.returncode:
        parser.exit(1, result.stderr)

    timestamps = list(frame_timestamps(result.stderr))
    frames = sorted(args.output.glob("frame-*.png"))
    if not frames or len(frames) != len(timestamps):
        parser.exit(1, "No frames in the window, or frame timestamps did not match the output.\n")
    with (args.output / "frames.csv").open("x", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["file", "video_seconds", "pts", "time_base"])
        for frame, (time, ticks, time_base) in zip(frames, timestamps, strict=True):
            writer.writerow([frame.name, f"{time:.9f}", ticks, time_base])


if __name__ == "__main__":
    main()
