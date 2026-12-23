# Morning report

3 tests, each run 5 times. The shift lasted 0.0 minutes and was restarted 0 time(s).

## Flaky
- price loads before stock (cart.test.mjs): failed 1 of 5

## Broken every time
- applies the 10% discount (cart.test.mjs)

## Fixed and verified
- None

## Needs you
- price loads before stock: not attempted, fixing is off (run with --fix)
- applies the 10% discount: always fails, so it needs a person

A test that failed 0 of 5 runs could still be flaky. More rounds find rarer failures.
