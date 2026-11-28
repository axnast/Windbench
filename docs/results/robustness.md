running 600 dev-seed exploratory rollouts on 8 workers ...
  40/600
  80/600
  120/600
  160/600
  200/600
  240/600
  280/600
  320/600
  360/600
  400/600
  440/600
  480/600
  520/600
  560/600
  600/600

## Exploratory robustness (dev seeds 1-5)
Post-hoc, not pre-registered, not used for any decision about the candidate. Latency is measurement (sensor-to-controller) latency only; actuator latency is zero.
Max tilt, jitter and motor rate are maxima over the step/light/gusty/strong rollouts and seeds (jitter rad/s, motor rate rad/s^2).

| condition | controller | light RMS | gusty RMS | strong RMS | step overshoot | step settling | max tilt | max jitter | max motor rate | sustained sat | failures |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| nominal | M3 gate | 0.694 | 3.579 | 4.747 | 0.042 | 14.00 | 30.11 deg | 0.052 | 266 | 0.0000 | none |
| nominal | M5 default | 0.665 | 3.579 | 4.747 | 0.042 | 14.00 | 30.11 deg | 0.052 | 266 | 0.0000 | none |
| nominal | autotuned | 0.112 | 0.921 | 0.958 | 0.064 | 5.56 | 30.01 deg | 0.174 | 923 | 0.0000 | none |
| latency 5 ms | M3 gate | 0.693 | 3.579 | 4.747 | 0.042 | 13.99 | 30.11 deg | 0.052 | 266 | 0.0000 | none |
| latency 5 ms | M5 default | 0.666 | 3.579 | 4.747 | 0.042 | 13.99 | 30.11 deg | 0.052 | 266 | 0.0000 | none |
| latency 5 ms | autotuned | 0.112 | 0.921 | 0.958 | 0.065 | 5.55 | 30.00 deg | 0.174 | 923 | 0.0000 | none |
| latency 10 ms | M3 gate | 0.694 | 3.579 | 4.748 | 0.042 | 13.98 | 30.10 deg | 0.052 | 266 | 0.0000 | none |
| latency 10 ms | M5 default | 0.666 | 3.579 | 4.748 | 0.042 | 13.98 | 30.10 deg | 0.052 | 266 | 0.0000 | none |
| latency 10 ms | autotuned | 0.112 | 0.921 | 0.958 | 0.066 | 5.54 | 30.00 deg | 0.174 | 922 | 0.0000 | none |
| latency 50 ms | M3 gate | 0.694 | 3.581 | 4.753 | 0.043 | 13.94 | 30.07 deg | 0.052 | 266 | 0.0000 | none |
| latency 50 ms | M5 default | 0.666 | 3.582 | 4.753 | 0.043 | 13.94 | 30.07 deg | 0.052 | 266 | 0.0000 | none |
| latency 50 ms | autotuned | 0.113 | 0.921 | 0.958 | 0.071 | 6.47 | 30.01 deg | 0.174 | 923 | 0.0000 | none |
| latency 100 ms | M3 gate | 0.694 | 3.586 | 4.761 | 0.044 | 13.88 | 30.00 deg | 0.052 | 265 | 0.0000 | none |
| latency 100 ms | M5 default | 0.640 | 3.586 | 4.761 | 0.044 | 13.88 | 30.00 deg | 0.052 | 265 | 0.0000 | none |
| latency 100 ms | autotuned | 0.113 | 0.922 | 0.958 | 0.078 | 7.16 | 32.81 deg | 0.175 | 911 | 0.0000 | none |
| sensor sigma x2 | M3 gate | 0.684 | 3.578 | 4.743 | 0.058 | 13.68 | 30.10 deg | 0.104 | 539 | 0.0000 | none |
| sensor sigma x2 | M5 default | 0.657 | 3.578 | 4.743 | 0.058 | 13.68 | 30.10 deg | 0.104 | 539 | 0.0000 | none |
| sensor sigma x2 | autotuned | 0.113 | 0.923 | 0.959 | 0.079 | 5.44 | 30.00 deg | 0.347 | 1951 | 0.0000 | none |
| wind from +y (90 deg) | M3 gate | 0.722 | 3.743 | 4.921 | 0.042 | 14.00 | 30.14 deg | 0.052 | 268 | 0.0000 | none |
| wind from +y (90 deg) | M5 default | 0.693 | 3.743 | 4.921 | 0.042 | 14.00 | 30.14 deg | 0.052 | 268 | 0.0000 | none |
| wind from +y (90 deg) | autotuned | 0.112 | 0.935 | 0.945 | 0.064 | 5.56 | 30.03 deg | 0.172 | 923 | 0.0000 | none |
| wind from 45 deg | M3 gate | 0.707 | 3.748 | 4.954 | 0.042 | 14.00 | 30.18 deg | 0.052 | 266 | 0.0000 | none |
| wind from 45 deg | M5 default | 0.668 | 3.748 | 4.954 | 0.042 | 14.00 | 30.18 deg | 0.052 | 266 | 0.0000 | none |
| wind from 45 deg | autotuned | 0.113 | 0.962 | 1.012 | 0.064 | 5.56 | 30.02 deg | 0.172 | 923 | 0.0000 | none |
| kT -10%, tau +30% | M3 gate | 2.130 | 3.520 | 4.581 | 0.000 | 120.00 | 26.24 deg | 0.038 | 195 | 0.0000 | 1: ground contact in flight |
| kT -10%, tau +30% | M5 default | 1.596 | 3.520 | 4.581 | 0.008 | 81.28 | 26.24 deg | 0.038 | 195 | 0.0000 | 1: ground contact in flight |
| kT -10%, tau +30% | autotuned | 0.128 | 1.029 | 1.088 | 0.006 | 19.78 | 30.05 deg | 0.126 | 666 | 0.0000 | none |
| mass +10% | M3 gate | 1.893 | 3.962 | 4.294 | 0.000 | 120.00 | 26.93 deg | 0.050 | 253 | 0.0000 | 1: ground contact in flight |
| mass +10% | M5 default | 1.358 | 3.962 | 4.294 | 0.010 | 79.06 | 26.93 deg | 0.050 | 253 | 0.0000 | 1: ground contact in flight |
| mass +10% | autotuned | 0.115 | 0.919 | 0.945 | 0.006 | 19.35 | 30.00 deg | 0.164 | 871 | 0.0000 | none |

### Flag rule check (tuned vs default)
Flag if the tuned controller hard-fails/diverges, or a tuned/default RMS ratio exceeds 2x its nominal ratio.

| condition | scenario | default RMS | tuned RMS | ratio | nominal ratio | ratio/x nominal | flag |
|---|---|---:|---:|---:|---:|---:|---|
| latency 5 ms | light | 0.666 | 0.112 | 0.169 | 0.169 | 1.00x | - |
| latency 5 ms | gusty | 3.579 | 0.921 | 0.257 | 0.257 | 1.00x | - |
| latency 5 ms | strong | 4.747 | 0.958 | 0.202 | 0.202 | 1.00x | - |
| latency 10 ms | light | 0.666 | 0.112 | 0.169 | 0.169 | 1.00x | - |
| latency 10 ms | gusty | 3.579 | 0.921 | 0.257 | 0.257 | 1.00x | - |
| latency 10 ms | strong | 4.748 | 0.958 | 0.202 | 0.202 | 1.00x | - |
| latency 50 ms | light | 0.666 | 0.113 | 0.169 | 0.169 | 1.00x | - |
| latency 50 ms | gusty | 3.582 | 0.921 | 0.257 | 0.257 | 1.00x | - |
| latency 50 ms | strong | 4.753 | 0.958 | 0.201 | 0.202 | 1.00x | - |
| latency 100 ms | light | 0.640 | 0.113 | 0.176 | 0.169 | 1.04x | - |
| latency 100 ms | gusty | 3.586 | 0.922 | 0.257 | 0.257 | 1.00x | - |
| latency 100 ms | strong | 4.761 | 0.958 | 0.201 | 0.202 | 1.00x | - |
| sensor sigma x2 | light | 0.657 | 0.113 | 0.172 | 0.169 | 1.02x | - |
| sensor sigma x2 | gusty | 3.578 | 0.923 | 0.258 | 0.257 | 1.00x | - |
| sensor sigma x2 | strong | 4.743 | 0.959 | 0.202 | 0.202 | 1.00x | - |
| wind from +y (90 deg) | light | 0.693 | 0.112 | 0.161 | 0.169 | 0.96x | - |
| wind from +y (90 deg) | gusty | 3.743 | 0.935 | 0.250 | 0.257 | 0.97x | - |
| wind from +y (90 deg) | strong | 4.921 | 0.945 | 0.192 | 0.202 | 0.95x | - |
| wind from 45 deg | light | 0.668 | 0.113 | 0.169 | 0.169 | 1.00x | - |
| wind from 45 deg | gusty | 3.748 | 0.962 | 0.257 | 0.257 | 1.00x | - |
| wind from 45 deg | strong | 4.954 | 1.012 | 0.204 | 0.202 | 1.01x | - |
| kT -10%, tau +30% | light | 1.596 | 0.128 | 0.080 | 0.169 | 0.47x | - |
| kT -10%, tau +30% | gusty | 3.520 | 1.029 | 0.292 | 0.257 | 1.14x | - |
| kT -10%, tau +30% | strong | 4.581 | 1.088 | 0.237 | 0.202 | 1.18x | - |
| mass +10% | light | 1.358 | 0.115 | 0.084 | 0.169 | 0.50x | - |
| mass +10% | gusty | 3.962 | 0.919 | 0.232 | 0.257 | 0.90x | - |
| mass +10% | strong | 4.294 | 0.945 | 0.220 | 0.202 | 1.09x | - |

overall: no condition flagged
