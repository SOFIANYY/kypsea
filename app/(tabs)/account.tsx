import { Redirect } from "expo-router";
import { ProfileView } from "../../components/ProfileView";
import { useAuth } from "../../lib/auth";

export default function AccountScreen() {
  const { user } = useAuth();
  if (!user) {
    return <Redirect href="/" />;
  }
  return <ProfileView userId={user.id} />;
}
