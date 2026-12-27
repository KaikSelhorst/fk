// Compiles the test files with the fk compiler (unless FK_COMPILE=0), so the
// whole suite runs against both the compiled and the runtime JSX paths.
import { plugin } from "bun";
import { fk } from "../src/build/plugin";

plugin(fk());
