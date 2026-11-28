# Ziegler-Nichols identification

dt = 0.001 s, no disturbances during identification; scoring uses the noisy full-length suite.
Oscillation rule: >= 3 cycles, half-period drift < 5%, amplitude > 1% of the step;
the ultimate gain is where peak trend crosses 1 (decaying below, growing above).

## ZN ultimate-gain
rate loop | ultimate-gain sweep (expected discrete/saturation artifact): no finite ultimate gain within safety caps -> kept default rate gains
attitude loop (ZN rate closed) | Ku=28.275, Tu=0.8434 s, 7 half-periods, drift=1.66%, amplitude=0.161, trend=1.000 -> tilt=yaw Kp=12.7237, Ti=0.7000 s
position loop (both inner loops ZN) | no finite ultimate gain within safety caps -> kept default position gains

## ZN reaction-curve PID
rate loop | reaction curve: R=1.0000 s^-2 per s^-2, L=0.0490 s; Kp=24.4848, Ti=0.0980 s, Td=0.0245 s
attitude loop (ZN rate closed) | Ku=99.890, Tu=0.7570 s, 8 half-periods, drift=0.79%, amplitude=0.315, trend=1.001 -> tilt=yaw Kp=44.9507, Ti=0.6283 s
position loop (both inner loops ZN) | no finite ultimate gain within safety caps -> kept default position gains

## ZN reaction-curve PI
rate: R=1.0000, L=0.0490 s; Kp=18.3636, Ti=0.1632 s, Kd=0; attitude/position as in the PID variant

## ZN reaction-curve PI, rate loop only
rate PI as above; attitude and position at M5 defaults (ZN applied only where well defined)

The rate loop's continuous-time characteristic tau s^2 + s + kp is stable for all
kp > 0, so any finite rate-loop Ku is a discrete-delay/saturation artifact; it is
reported as such and not hand-corrected.
