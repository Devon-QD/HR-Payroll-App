import { RouteNotFoundState } from "@/src/components/layout/route-states";

export default function PeopleNotFound() {
  return <RouteNotFoundState homeHref="/people" homeLabel="People" />;
}
