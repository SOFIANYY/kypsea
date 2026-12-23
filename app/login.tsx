import { router } from "expo-router";
import { LoginForm } from "../components/LoginForm";

export default function LoginScreen() {
  return <LoginForm onSuccess={() => router.back()} onClose={() => router.back()} />;
}
