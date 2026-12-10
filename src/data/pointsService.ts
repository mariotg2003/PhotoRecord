import type { SupabaseClient } from "@supabase/supabase-js";

export type RewardTier = 1 | 2 | 3;
export type RewardStatus = "AVAILABLE" | "PENDING" | "COMPLETED";
export type TransactionType = "EARN" | "REDEEM" | "BONUS";

export type Reward = {
  id: string; title: string; description: string | null; pointsCost: number; tier: RewardTier;
  icon: string; status: RewardStatus; active: boolean; redeemedAt: string | null; completedAt: string | null;
};
export type PointTransaction = { id: string; amount: number; reason: string; type: TransactionType; createdAt: string };
export type NewReward = { title: string; description?: string; pointsCost: number; tier: RewardTier; icon: string };

export const POINTS = { MEMORY: 10, RETRO_BONUS: 10, COLLAGE: 15, COMPLETED_REWARD: 20 } as const;

export interface PointsService {
  getBalance(): Promise<number>;
  subscribeBalance(onChange: () => void, onError: (message: string) => void): () => void;
  verifyMemoryAward(memoryId: string, amount: number): Promise<void>;
  listTransactions(limit?: number): Promise<PointTransaction[]>;
  listRewards(): Promise<Reward[]>;
  /** Descuenta el coste del bote común de forma atómica y devuelve el nuevo saldo. */
  redeem(rewardId: string): Promise<number>;
  /** Cierra una recompensa pendiente (+20 pts) y devuelve el nuevo saldo. */
  complete(rewardId: string): Promise<number>;
  createReward(reward: NewReward): Promise<Reward>;
  updateReward(id: string, reward: NewReward): Promise<void>;
  setRewardActive(id: string, active: boolean): Promise<void>;
  deleteReward(id: string): Promise<void>;
}

type RewardRow = {
  id: string; title: string; description: string | null; points_cost: number; tier: RewardTier; icon: string | null;
  status: RewardStatus; active: boolean; redeemed_at: string | null; completed_at: string | null;
};
type TransactionRow = { id: string; amount: number; reason: string; type: TransactionType; created_at: string };

const rewardColumns = "id,title,description,points_cost,tier,icon,status,active,redeemed_at,completed_at";
const toReward = (row: RewardRow): Reward => ({
  id: row.id, title: row.title, description: row.description, pointsCost: row.points_cost, tier: row.tier,
  icon: row.icon ?? "🎁", status: row.status, active: row.active, redeemedAt: row.redeemed_at, completedAt: row.completed_at
});

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

export function createPointsService(client: SupabaseClient): PointsService {
  return {
    async getBalance() {
      const row = check(await client.from("shared_points").select("total_points").limit(1).maybeSingle<{ total_points: number }>());
      return row?.total_points ?? 0;
    },
    subscribeBalance(onChange, onError) {
      let active = true;
      const channel = client.channel(`photorecord-points-${crypto.randomUUID()}`)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "shared_points" }, () => {
          if (active) onChange();
        })
        .subscribe((status) => {
          if (active && (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED")) {
            onError("No se pudo mantener la actualización en tiempo real de los puntos.");
          }
        });
      return () => {
        active = false;
        void client.removeChannel(channel).catch((reason: unknown) => console.error("No se pudo cerrar el canal de puntos:", reason));
      };
    },
    async verifyMemoryAward(memoryId, amount) {
      const row = check(await client.from("point_transactions").select("amount")
        .eq("source_memory_id", memoryId).maybeSingle<{ amount: number }>());
      if (!row || row.amount !== amount) {
        throw new Error("No se encontró el movimiento de puntos. Comprueba que la migración de puntos esté aplicada.");
      }
    },
    async listTransactions(limit = 50) {
      const rows = check(await client.from("point_transactions").select("id,amount,reason,type,created_at")
        .order("created_at", { ascending: false }).limit(limit).returns<TransactionRow[]>());
      return rows.map((row) => ({ id: row.id, amount: row.amount, reason: row.reason, type: row.type, createdAt: row.created_at }));
    },
    async listRewards() {
      const rows = check(await client.from("rewards").select(rewardColumns).order("points_cost", { ascending: true }).returns<RewardRow[]>());
      return rows.map(toReward);
    },
    async redeem(rewardId) {
      return check(await client.rpc("redeem_reward", { p_reward_id: rewardId })) as number;
    },
    async complete(rewardId) {
      return check(await client.rpc("complete_reward", { p_reward_id: rewardId })) as number;
    },
    async createReward(reward) {
      const row = check(await client.from("rewards").insert({
        title: reward.title, description: reward.description || null, points_cost: reward.pointsCost, tier: reward.tier, icon: reward.icon
      }).select(rewardColumns).single<RewardRow>());
      return toReward(row);
    },
    async updateReward(id, reward) {
      check(await client.from("rewards").update({
        title: reward.title, description: reward.description || null, points_cost: reward.pointsCost, tier: reward.tier, icon: reward.icon
      }).eq("id", id).eq("status", "AVAILABLE").select("id").single());
    },
    async setRewardActive(id, active) {
      check(await client.from("rewards").update({ active }).eq("id", id).eq("status", "AVAILABLE").select("id").single());
    },
    async deleteReward(id) {
      check(await client.from("rewards").delete().eq("id", id).eq("status", "AVAILABLE").select("id").single());
    }
  };
}
