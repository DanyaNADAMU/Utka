import { permanentRedirect } from "next/navigation";

export default function LegacyDashRedirect() {
  permanentRedirect("/");
}
