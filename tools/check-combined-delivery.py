"""Recompute the paired CPU and HTTP/2 frame totals from the retained observations."""
import argparse
import json
from pathlib import Path
from statistics import median


def reduce_measurement(record):
    cpu = record['cpuObservations']
    count = cpu['requestsPerSample']
    rounds = cpu['rounds']
    hz = cpu['ticksPerSecond']
    if min(count, rounds, hz) <= 0:
        raise ValueError('Invalid CPU sampling interval')
    results = {}
    for workload, pair in cpu['workerTicks'].items():
        before, after = pair['before'], pair['after']
        if len(before) != rounds or len(after) != rounds or min(before + after) <= 0:
            raise ValueError(f'Incomplete CPU samples for {workload}')
        change = [100 * (a - b) / a for a, b in zip(before, after)]
        results[workload] = {
            'beforeMedianWorkerUs': round(median(before) * 1_000_000 / (hz * count), 3),
            'afterMedianWorkerUs': round(median(after) * 1_000_000 / (hz * count), 3),
            'medianPairedPercentSaved': round(median(change), 2),
            'pairedPercentSavedRange': [round(min(change), 2), round(max(change), 2)],
        }
    frames = {}
    for profile, phases in record['http2Observations'].items():
        frames[profile] = {}
        for phase, pair in phases.items():
            sizes = {}
            for side in ('before', 'after'):
                payloads = pair[side]['headersAndDataPayloadBytes']
                if len(payloads) != 2 or min(payloads) <= 0 or pair[side]['responseTlsRecords'] < 1:
                    raise ValueError(f'Missing response frames for {profile} {phase}')
                if payloads[1] != record['bodyBytes'][profile]:
                    raise ValueError(f'Response body changed for {profile} {phase}')
                sizes[side] = sum(payloads) + 9 * len(payloads)
            frames[profile][phase] = [sizes['before'], sizes['after']]
    return {
        'cpuRequests': 2 * rounds * count * len(results),
        'workerCpu': results,
        'http2ResponseFrameBytesBeforeAfter': frames,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('measurement', type=Path)
    args = parser.parse_args()
    record = json.loads(args.measurement.read_text())
    observed = reduce_measurement(record)
    if observed != record['reduced']:
        raise SystemExit('The stored results differ from the retained observations')
    print(json.dumps(observed, indent=2))


if __name__ == '__main__':
    main()
