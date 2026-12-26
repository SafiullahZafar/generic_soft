import type { Metadata } from "next";
import DemoScreen from "./demo-screen";

export const metadata: Metadata = {
  title: "Try the demo | PixoraPOS",
  description: "Open a private demo shop. No account needed.",
};

export default function DemoPage() {
  return <DemoScreen />;
}
