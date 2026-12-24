import { Receipt } from "lucide-react";
import {
	formatOrderAmount,
	orderTotalLabel,
} from "@/modules/orders/lib/order-amount";
import { type PublicOrder, statusText } from "../../cdek/domain";
import { PAYMENT_STATUS_LABELS } from "../lib/labels";
import type { OrderDetailView } from "../types";
import styles from "./Orders.module.css";

type PaymentStatus = OrderDetailView["payment"]["status"];

interface OrderPriceSummaryProps {
	status: OrderDetailView["status"];
	cdek?: PublicOrder | null;
	subtotal: number;
	discount: number;
	total: number;
	/** Стоимость доставки — строка показывается только если > 0. */
	shippingCost?: number;
	/**
	 * Промокод заказа. Его сумма уже входит в `discount`, поэтому строка
	 * «Скидка» показывает остаток — иначе одна и та же уступка была бы
	 * посчитана в итоге дважды.
	 */
	promo?: { code: string; amount: number } | null;
	/** Статус оплаты — подпись рядом с итогом. */
	paymentStatus: PaymentStatus;
}

const PAYMENT_STATUS_CLASS: Record<NonNullable<PaymentStatus>, string> = {
	pending: styles.statusWait,
	paid: styles.statusDone,
	failed: styles.statusStopped,
	refunded: styles.statusStopped,
};

/**
 * Стоимость заказа.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * ЧТО ЗДЕСЬ ВАЖНО И ПОЧЕМУ ИМЕННО ТАК
 * ────────────────────────────────────────────────────────────────────────────
 * Блок отвечает на один вопрос: откуда взялась итоговая сумма. Поэтому все
 * слагаемые набраны одним кеглем и одним весом — ни одно из них не важнее
 * другого, — а итог отбит линией и вдвое крупнее: он единственный, ради чего
 * блок открывают.
 *
 * Скидка по промокоду выделена отдельной строкой с самим кодом: покупатель,
 * применивший код, должен видеть подтверждение, что код сработал, а не
 * безымянную «Скидку», по которой это не проверить. Прочие скидки (товарные и
 * корзинная) остаются одной строкой — они не результат его действия, и
 * разбивать их не на что.
 *
 * Расчёт здесь не производится: все величины приходят снимком из заказа.
 * Единственная арифметика — вычитание промокода из общей скидки, чтобы одна и
 * та же уступка не была показана дважды.
 */
export function OrderPriceSummary({
	status,
	cdek,
	subtotal,
	discount,
	total,
	shippingCost = 0,
	paymentStatus,
	promo,
}: OrderPriceSummaryProps) {
	const promoAmount = promo && promo.amount > 0 ? promo.amount : 0;
	// Остаток скидки после вычета промокода. Math.max — страховка от
	// исторического заказа, где снимок цен по какой-то причине не сходится:
	// отрицательная «Скидка» была бы заведомой ерундой на глазах покупателя.
	const otherDiscount = Math.max(0, discount - promoAmount);

	return (
		<section className={styles.block}>
			<div className={styles.blockHead}>
				<h3 className={styles.blockTitle}>
					<Receipt size={13} aria-hidden />
					Стоимость
				</h3>
			</div>

			<dl className={styles.sum}>
				<div className={styles.sumRow}>
					<dt className={styles.sumLabel}>Товары</dt>
					<dd className={styles.sumValue}>{formatOrderAmount(subtotal)}</dd>
				</div>

				{otherDiscount > 0 && (
					<div className={`${styles.sumRow} ${styles.sumDiscount}`}>
						<dt className={styles.sumLabel}>Скидка</dt>
						<dd className={styles.sumValue}>
							−{formatOrderAmount(otherDiscount)}
						</dd>
					</div>
				)}

				{promoAmount > 0 && promo && (
					<div className={`${styles.sumRow} ${styles.sumDiscount}`}>
						<dt className={styles.sumLabel}>
							Промокод <span className={styles.sumCode}>{promo.code}</span>
						</dt>
						<dd className={styles.sumValue}>
							−{formatOrderAmount(promoAmount)}
						</dd>
					</div>
				)}

				{cdek ? (
					<div className={styles.sumRow}>
						<dt className={styles.sumLabel}>Доставка</dt>
						<dd className="ym-hide-content">{statusText(cdek)}</dd>
					</div>
				) : (
					shippingCost > 0 && (
						<div className={styles.sumRow}>
							<dt className={styles.sumLabel}>Доставка</dt>
							<dd className={styles.sumValue}>
								{formatOrderAmount(shippingCost)}
							</dd>
						</div>
					)
				)}

				<div className={styles.sumTotal}>
					<dt className={styles.sumTotalLabel}>
						{orderTotalLabel(status, paymentStatus, cdek)}
						{paymentStatus && (
							<span
								className={`${styles.status} ${PAYMENT_STATUS_CLASS[paymentStatus]}`}
							>
								Статус оплаты: {PAYMENT_STATUS_LABELS[paymentStatus]}
							</span>
						)}
					</dt>
					<dd className={styles.sumTotalValue}>{formatOrderAmount(total)}</dd>
				</div>
			</dl>
		</section>
	);
}

export default OrderPriceSummary;
