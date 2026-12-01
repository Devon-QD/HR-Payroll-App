import { RouteNotFoundState } from "@/src/components/layout/route-states";

export default function MeNotFound() {
  return <RouteNotFoundState homeHref="/me" homeLabel="My profile" />;
}
