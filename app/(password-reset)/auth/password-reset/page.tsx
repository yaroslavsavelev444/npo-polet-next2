import { redirect } from "next/navigation";
import { ResetPasswordForm } from "@/modules/auth/components/PasswordResetForm";

interface ResetPasswordPageProps {
	searchParams: Promise<{ token?: string }>;
}

/**
 * Принимает ссылку из письма и передаёт токен в форму.
 * Страница рендерится в отдельном документе без Метрики.
 */
export default async function ResetPasswordPage({
	searchParams,
}: ResetPasswordPageProps) {
	const { token } = await searchParams;

	if (!token) {
		redirect("/auth/forgot-password");
	}

	return <ResetPasswordForm token={token} />;
}
