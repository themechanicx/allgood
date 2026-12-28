'use client';

import { useEffect, useState } from 'react';
import type { BusinessProfileDTO } from '@chat/shared';
import { ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';

export function BusinessStorefrontDrawer({
  open,
  onOpenChange,
  businessUserId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessUserId: string;
}) {
  const [profile, setProfile] = useState<BusinessProfileDTO | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open || !businessUserId) return;
    apiFetch<BusinessProfileDTO | null>(`/api/business/${encodeURIComponent(businessUserId)}`)
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [open, businessUserId]);

  const sendInquiry = async () => {
    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty]) => ({ itemId, qty }));
    if (items.length === 0) return;
    try {
      await apiFetch(`/api/business/${encodeURIComponent(businessUserId)}/inquiries`, {
        method: 'POST',
        body: JSON.stringify({ items, note: note.trim() }),
      });
      toast.success('Order inquiry sent in chat');
      setCart({});
      setNote('');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send inquiry');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShoppingBag className="size-4 text-primary" />
            {profile?.businessName || 'Business Storefront'}
          </DialogTitle>
          <DialogDescription>
            {profile?.category || 'Browse catalog and send an order inquiry directly in chat.'}
          </DialogDescription>
        </DialogHeader>
        {!profile || profile.catalog.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            No products listed yet.
          </p>
        ) : (
          <div className="space-y-3 text-xs">
            <ul className="divide-y divide-border rounded-xl border border-border">
              {profile.catalog.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <div>
                    <p className="font-semibold">{item.title}</p>
                    <p className="text-muted-foreground">
                      {item.currency} {item.price}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7"
                    onClick={() => setCart((c) => ({ ...c, [item.id]: (c[item.id] ?? 0) + 1 }))}
                  >
                    + Add {cart[item.id] ? `(${cart[item.id]})` : ''}
                  </Button>
                </li>
              ))}
            </ul>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Delivery note (optional)"
              className="h-8 text-xs"
            />
            <Button
              className="w-full"
              size="sm"
              disabled={Object.values(cart).every((q) => q <= 0)}
              onClick={() => void sendInquiry()}
            >
              Send order inquiry
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
