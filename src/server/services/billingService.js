// billingService.js — Cálculo central de cobrança (100% parametrizável)
import { queryOne, query } from "../db.js";
import { round2 } from "../utils/money.js";
import { diffMinutes } from "../utils/date.js";

/**
 * Retorna o effective tariff de uma ocupação:
 * 1. Se houver snapshot salvo na ocupação, usa o snapshot
 * 2. Caso contrário, lê do quarto (campo próprio ou herda do tipo)
 */
export function getEffectiveTariff(occupation, room, roomType) {
  return {
    base_price: room?.base_price ?? roomType?.base_price ?? 0,
    overnight_price: room?.overnight_price ?? roomType?.overnight_price ?? 0,
    surcharge_price: room?.surcharge_price ?? roomType?.surcharge_price ?? 0,
    grace_minutes: room?.grace_minutes ?? roomType?.grace_minutes ?? 10,
    surcharge_after_minutes: room?.surcharge_after_minutes ?? roomType?.surcharge_after_minutes ?? 60,
    surcharge_interval_minutes: room?.surcharge_interval_minutes ?? roomType?.surcharge_interval_minutes ?? 60,
    overnight_duration_minutes: room?.overnight_duration_minutes ?? roomType?.overnight_duration_minutes ?? 720,
  };
}

export function calculateRoomCharge(occupationId, options = {}) {
  const { forceMinCharge = false } = options;
  const occupation = queryOne("SELECT * FROM occupations WHERE id = ?", [occupationId]);
  if (!occupation) throw { status: 404, message: "Ocupação não encontrada" };

  const room = queryOne("SELECT * FROM rooms WHERE id = ?", [occupation.room_id]);
  const roomType = room?.room_type_id ? queryOne("SELECT * FROM room_types WHERE id = ?", [room.room_type_id]) : null;
  const tariff = getEffectiveTariff(occupation, room || {}, roomType);

  const endTime = occupation.ended_at || occupation.canceled_at || new Date().toISOString();
  const totalMinutes = diffMinutes(occupation.started_at, endTime);

  const details = [];
  let base_amount = 0;
  let surcharge_amount = 0;
  let overnight_amount = 0;

  if (occupation.status === 'canceled') {
    details.push({ label: "Cancelado", amount: 0 });
  } else if (occupation.overnight_applied) {
    overnight_amount = round2(tariff.overnight_price);
    details.push({ label: "Pernoite", amount: overnight_amount });

    if (tariff.overnight_duration_minutes && totalMinutes > tariff.overnight_duration_minutes + tariff.grace_minutes) {
      const extraMinsWithGrace = totalMinutes - tariff.overnight_duration_minutes - tariff.grace_minutes;
      const cycles = Math.floor((extraMinsWithGrace - 1) / tariff.surcharge_interval_minutes) + 1;
      surcharge_amount = round2(tariff.surcharge_price * cycles);
      details.push({ label: `Adicional Pós-Pernoite (${cycles}x)`, amount: surcharge_amount, cycles });
    } else if (tariff.overnight_duration_minutes && totalMinutes > tariff.overnight_duration_minutes) {
      details.push({ label: "Tolerância Pós-Pernoite", amount: 0, minutes: totalMinutes - tariff.overnight_duration_minutes });
    }
  } else {
    // Cobrança por tempo
    if (totalMinutes >= tariff.grace_minutes || forceMinCharge) {
      base_amount = round2(tariff.base_price);
      details.push({ label: "Valor base", amount: base_amount, minutes: totalMinutes });

      if (totalMinutes > tariff.surcharge_after_minutes + tariff.grace_minutes) {
        // Quantos ciclos passaram desde o surcharge_after_minutes, DANDO A TOLERÂNCIA?
        const extraMinutesWithGrace = totalMinutes - tariff.surcharge_after_minutes - tariff.grace_minutes;
        const cycles = Math.floor((extraMinutesWithGrace - 1) / tariff.surcharge_interval_minutes) + 1;
        surcharge_amount = round2(tariff.surcharge_price * cycles);
        details.push({ label: `Adicional (${cycles}x)`, amount: surcharge_amount, cycles });
      } else if (totalMinutes > tariff.surcharge_after_minutes) {
        details.push({ label: "Tolerância do adicional", amount: 0, minutes: totalMinutes - tariff.surcharge_after_minutes });
      }
    } else {
      details.push({ label: "Dentro da tolerância", amount: 0, minutes: totalMinutes });
    }
  }

  const occupationProducts = query("SELECT op.*, p.name as product_name FROM occupation_products op JOIN products p ON p.id = op.product_id WHERE op.occupation_id = ? AND op.canceled_at IS NULL", [occupationId]);
  const products_amount = round2(occupationProducts.reduce((s, p) => s + (p.total_price || 0), 0));

  const payments = query("SELECT p.*, pm.name as method_name FROM payments p JOIN payment_methods pm ON pm.id = p.method_id WHERE p.occupation_id = ? AND p.status = 'paid'", [occupationId]);
  const paid_amount = round2(payments.reduce((s, p) => s + (p.amount || 0), 0));

  const total_amount = round2(base_amount + surcharge_amount + overnight_amount + products_amount);
  const remaining_amount = round2(Math.max(0, total_amount - paid_amount));

  return {
    occupation_id: occupationId,
    room_id: occupation.room_id,
    started_at: occupation.started_at,
    ended_at: occupation.ended_at,
    status: occupation.status,
    overnight_applied: !!occupation.overnight_applied,
    time_minutes: totalMinutes,
    tariff,
    base_amount,
    surcharge_amount,
    overnight_amount,
    products_amount,
    paid_amount,
    total_amount,
    remaining_amount,
    products: occupationProducts,
    payments,
    calculation_details: details,
  };
}

export default { calculateRoomCharge, getEffectiveTariff };
