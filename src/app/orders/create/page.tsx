"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ProductPickerModal } from "@/components/orders/ProductPickerModal";
import { AddressPickerModal } from "@/components/orders/AddressPickerModal";
import { Modal } from "@/components/ui/Modal";
import { orderService } from "@/services/orderService";
import { productService } from "@/services/productService";
import { settingsService } from "@/services/settingsService";
import {
  lookupAddress,
  detectOldAddress,
  getProvinceNames,
  getWardNames,
  stripDistrictFromWard,
  OldAddressWarning,
} from "@/services/addressLookupService";
import {
  getOldProvinces,
  getOldDistricts,
  getOldWards,
  matchOldProvince,
  matchOldDistrict,
  findDistrictByWard,
  OldProvince,
  OldDistrict,
  OldWard,
} from "@/services/oldAddressService";
import { parseCustomerText } from "@/utils/parseCustomerText";
import { parseProductMessage } from "@/utils/parseProductMessage";
import {
  AppSettings,
  DiscountType,
  OrderType,
  PaymentMethod,
  PlatformFeeType,
  Product,
} from "@/types";
import { inventoryService } from "@/services/inventoryService";
import { formatInputNumber, formatVND, parseNumber } from "@/utils/currency";
import { generateId } from "@/utils/uuid";

interface DraftItem {
  product: Product;
  quantity: number;
  isGift: boolean;
  selectedSize?: string;
}

const ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: "normal", label: "Đơn Thường" },
  { value: "tiktok", label: "TikTok" },
  { value: "shopee", label: "Shopee" },
];

function CreateOrderForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get("editId");

  // Customer fields
  const [orderCode, setOrderCode] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerProvince, setCustomerProvince] = useState("");
  const [customerDistrict, setCustomerDistrict] = useState("");
  const [customerWard, setCustomerWard] = useState("");
  const [notes, setNotes] = useState("");
  const [oldAddressWarning, setOldAddressWarning] = useState<OldAddressWarning | null>(null);

  // Order config
  const [orderType, setOrderType] = useState<OrderType>("normal");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cod");
  const [discountType, setDiscountType] = useState<DiscountType>("percent");
  const [discountValue, setDiscountValue] = useState("");
  const [shippingFee, setShippingFee] = useState("");
  const [platformFeeType, setPlatformFeeType] = useState<PlatformFeeType>("percent");
  const [platformFeeValue, setPlatformFeeValue] = useState("");
  const [deposit, setDeposit] = useState("");

  // Items
  const [items, setItems] = useState<DraftItem[]>([]);
  const [giftItems, setGiftItems] = useState<DraftItem[]>([]);

  // Modals
  const [pickerVisible, setPickerVisible] = useState(false);
  const [giftPickerVisible, setGiftPickerVisible] = useState(false);
  const [addressPickerField, setAddressPickerField] = useState<"province" | "district" | "ward" | null>(null);
  const [autoFillText, setAutoFillText] = useState("");
  const [addressLevel, setAddressLevel] = useState<"2level" | "3level">("2level");
  // Old (3-level) address state
  const [oldProvinces, setOldProvinces] = useState<OldProvince[]>([]);
  const [oldDistricts, setOldDistricts] = useState<OldDistrict[]>([]);
  const [oldWards, setOldWards] = useState<OldWard[]>([]);
  const [oldProvinceCode, setOldProvinceCode] = useState<number | null>(null);
  const [oldDistrictCode, setOldDistrictCode] = useState<number | null>(null);
  const [catalogPasteVisible, setCatalogPasteVisible] = useState(false);
  const [catalogPasteText, setCatalogPasteText] = useState("");

  // Size confirmation
  const [sizeConfirmed, setSizeConfirmed] = useState(false);

  // State
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(!!editId);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [editingConfirmedOrder, setEditingConfirmedOrder] = useState(false);
  const [isExchangeOrder, setIsExchangeOrder] = useState(false);
  const sessionIdRef = useRef(generateId());
  // Store original items when editing a confirmed order (for stock diff calculation)
  const originalItemsRef = useRef<{ productId: string; quantity: number; selectedSize?: string }[]>([]);

  // Load settings + default shipping fee
  useEffect(() => {
    settingsService.get().then((s) => {
      setAppSettings(s);
      if (!editId && s.defaultShippingFeeEnabled && s.defaultShippingFee > 0) {
        setShippingFee(String(s.defaultShippingFee));
      }
    });
  }, [editId]);

  // Load old provinces when 3-level mode is activated
  useEffect(() => {
    if (addressLevel === "3level" && oldProvinces.length === 0) {
      getOldProvinces().then(setOldProvinces);
    }
  }, [addressLevel, oldProvinces.length]);

  // Load old districts when province changes in 3-level mode
  useEffect(() => {
    if (oldProvinceCode) {
      getOldDistricts(oldProvinceCode).then(setOldDistricts);
    } else {
      setOldDistricts([]);
    }
    setOldDistrictCode(null);
    setOldWards([]);
  }, [oldProvinceCode]);

  // Load old wards when district changes in 3-level mode
  useEffect(() => {
    if (oldDistrictCode) {
      getOldWards(oldDistrictCode).then(setOldWards);
    } else {
      setOldWards([]);
    }
  }, [oldDistrictCode]);

  // Load existing order for edit mode
  useEffect(() => {
    if (!editId) return;
    const sessionId = sessionIdRef.current;

    (async () => {
      const order = await orderService.getById(editId);
      if (!order) {
        router.push("/orders");
        return;
      }
      await orderService.setEditingBy(editId, sessionId);
      setOrderCode(order.orderCode ?? "");
      setCustomerName(order.customerName);
      setCustomerPhone(order.customerPhone);
      setCustomerAddress(order.customerAddress);
      setCustomerProvince(order.customerProvince ?? "");
      setCustomerDistrict(order.customerDistrict ?? "");
      if (order.customerDistrict) setAddressLevel("3level");
      setCustomerWard(order.customerWard ?? "");
      setNotes(order.notes);
      setDiscountType(order.discountType);
      setDiscountValue(order.discountValue > 0 ? String(order.discountValue) : "");
      setShippingFee(order.shippingFee > 0 ? String(order.shippingFee) : "");
      if (order.paymentMethod) setPaymentMethod(order.paymentMethod);
      if (order.exchangeFromOrderId) {
        setIsExchangeOrder(true);
      }
      if (order.status !== "draft") {
        setEditingConfirmedOrder(true);
        originalItemsRef.current = order.items
          .filter((i) => !i.isGift)
          .map((i) => ({ productId: i.productId, quantity: i.quantity, selectedSize: i.selectedSize }));
      }
      setOrderType(order.orderType ?? "normal");
      setPlatformFeeType(order.platformFeeType ?? "percent");
      setPlatformFeeValue(order.platformFeeValue > 0 ? String(order.platformFeeValue) : "");
      setDeposit(order.deposit > 0 ? String(order.deposit) : "");
      setSizeConfirmed(order.sizeConfirmed ?? false);
      // Fetch real product data for sizes/stock
      const uniqueProductIds = [...new Set(order.items.map((i) => i.productId))];
      const productMap = new Map<string, Product>();
      await Promise.all(
        uniqueProductIds.map(async (pid) => {
          const p = await productService.getById(pid);
          if (p) productMap.set(pid, p);
        }),
      );
      const allItems = order.items.map((i) => {
        const realProduct = productMap.get(i.productId);
        return {
          product: realProduct ?? {
            id: i.productId,
            name: i.productName,
            sku: i.productSku,
            color: i.productColor,
            size: i.productSize,
            categoryId: null,
            categoryName: null,
            qrCode: null,
            imageUri: i.productImageUri,
            realImageUris: [],
            price: i.unitPrice,
            costPrice: i.costPrice,
            stock: 0,
            sizes: [],
            builderImageUri: null,
            charmType: 'xo',
            createdAt: 0,
            updatedAt: 0,
          } as Product,
          quantity: i.quantity,
          isGift: i.isGift,
          selectedSize: i.selectedSize,
        };
      });
      setItems(allItems.filter((i) => !i.isGift));
      setGiftItems(allItems.filter((i) => i.isGift));
      setLoading(false);
    })();

    const handleBeforeUnload = () => {
      orderService.clearEditingBy(editId, sessionId);
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      orderService.clearEditingBy(editId, sessionId);
    };
  }, [editId, router]);

  // Handlers
  const handlePickerConfirm = (selections: { product: Product; quantity: number }[]) => {
    setItems((prev) => {
      // Keep items that are still selected, update quantities
      const selectedMap = new Map(selections.map((s) => [s.product.id, s]));
      const kept = prev.filter((i) => selectedMap.has(i.product.id)).map((i) => {
        const sel = selectedMap.get(i.product.id)!;
        return { ...i, product: sel.product, quantity: sel.quantity };
      });
      const keptIds = new Set(kept.map((i) => i.product.id));
      const added = selections
        .filter((s) => !keptIds.has(s.product.id))
        .map((s) => ({ product: s.product, quantity: s.quantity, isGift: false as const, selectedSize: undefined as string | undefined }));
      return [...kept, ...added];
    });
  };

  const handleGiftPickerConfirm = (selections: { product: Product; quantity: number }[]) => {
    setGiftItems(selections.map((s) => ({ product: s.product, quantity: s.quantity, isGift: true as const })));
  };

  const setItemSize = (productId: string, sizeName: string) => {
    setItems((prev) => prev.map((i) => i.product.id === productId ? { ...i, selectedSize: sizeName } : i));
  };

  const setGiftItemSize = (productId: string, sizeName: string) => {
    setGiftItems((prev) => prev.map((i) => i.product.id === productId ? { ...i, selectedSize: sizeName } : i));
  };

  const itemKey = (item: DraftItem) => item.selectedSize ? `${item.product.id}::${item.selectedSize}` : item.product.id;

  const updateQuantity = (key: string, delta: number) => {
    setItems((prev) =>
      prev.map((i) => itemKey(i) === key ? { ...i, quantity: Math.max(1, i.quantity + delta) } : i),
    );
  };

  const removeItem = (key: string) => {
    setItems((prev) => prev.filter((i) => itemKey(i) !== key));
  };

  const updateGiftQuantity = (key: string, delta: number) => {
    setGiftItems((prev) =>
      prev.map((i) => itemKey(i) === key ? { ...i, quantity: Math.max(1, i.quantity + delta) } : i),
    );
  };

  const removeGiftItem = (key: string) => {
    setGiftItems((prev) => prev.filter((i) => itemKey(i) !== key));
  };

  const handleAutoFill = async (text: string, level: "2level" | "3level" = "2level") => {
    const result = parseCustomerText(text);
    if (result.name) setCustomerName(result.name);
    if (result.phone) setCustomerPhone(result.phone);
    if (result.address) setCustomerAddress(result.address);
    const addrSource = result.address || text;

    if (level === "3level") {
      const provinces = oldProvinces.length > 0 ? oldProvinces : await getOldProvinces();
      if (oldProvinces.length === 0) setOldProvinces(provinces);

      const addrResult = lookupAddress(addrSource);
      const pMatch = matchOldProvince(provinces, addrResult.province || addrSource);
      if (pMatch) {
        setCustomerProvince(pMatch.name);
        setOldProvinceCode(pMatch.code);

        const wardHint = addrResult.ward ? stripDistrictFromWard(addrResult.ward) : '';
        const found = wardHint ? await findDistrictByWard(pMatch.code, wardHint) : null;
        if (found) {
          const districts = await getOldDistricts(pMatch.code);
          setOldDistricts(districts);
          setCustomerDistrict(found.district.name);
          setOldDistrictCode(found.district.code);
          const wards = await getOldWards(found.district.code);
          setOldWards(wards);
          setCustomerWard(found.ward.name);
        } else {
          const districts = await getOldDistricts(pMatch.code);
          setOldDistricts(districts);
          const districtHint = addrResult.district || '';
          const dMatch = districtHint ? matchOldDistrict(districts, districtHint) : null;
          if (dMatch) {
            setCustomerDistrict(dMatch.name);
            setOldDistrictCode(dMatch.code);
          } else {
            setCustomerDistrict('');
            setOldDistrictCode(null);
          }
          setCustomerWard('');
        }
      }
    } else {
      const addrResult = lookupAddress(addrSource);
      if (addrResult.province) setCustomerProvince(addrResult.province);
      if (addrResult.ward) setCustomerWard(addrResult.ward);
      setCustomerDistrict('');
      setOldProvinceCode(null);
      setOldDistrictCode(null);
    }
    setOldAddressWarning(detectOldAddress(addrSource));
  };

  const handleCatalogPaste = async (text: string) => {
    const entries = parseProductMessage(text);
    if (entries.length === 0) {
      alert("Không tìm thấy mã sản phẩm nào trong tin nhắn.");
      return;
    }
    const allProducts = await productService.getAll();
    const skuMap = new Map<string, Product>();
    for (const p of allProducts) {
      if (p.sku) skuMap.set(p.sku.toUpperCase(), p);
    }
    const matched: DraftItem[] = [];
    const notFound: string[] = [];
    const outOfStock: string[] = [];
    for (const entry of entries) {
      const product = skuMap.get(entry.sku);
      if (product) {
        const qty = Math.min(entry.quantity, product.stock);
        if (qty > 0) {
          matched.push({ product, quantity: qty, isGift: false });
        } else {
          outOfStock.push(entry.sku);
        }
      } else {
        notFound.push(entry.sku);
      }
    }
    if (matched.length > 0) {
      setItems((prev) => {
        const newItems = matched.filter(
          (m) => !prev.some((i) => !i.isGift && i.product.id === m.product.id),
        );
        const updated = prev.map((i) => {
          if (i.isGift) return i;
          const match = matched.find((m) => m.product.id === i.product.id);
          if (match) return { ...i, quantity: Math.min(i.quantity + match.quantity, i.product.stock) };
          return i;
        });
        return [...updated, ...newItems];
      });
    }
    setCatalogPasteVisible(false);
    setCatalogPasteText("");
    const msgs: string[] = [];
    if (matched.length > 0) msgs.push(`Đã thêm ${matched.length} sản phẩm.`);
    if (notFound.length > 0) msgs.push(`Không tìm thấy: ${notFound.join(", ")}`);
    if (outOfStock.length > 0) msgs.push(`Hết hàng: ${outOfStock.join(", ")}`);
    if (notFound.length > 0 || outOfStock.length > 0) {
      alert(msgs.join("\n"));
    }
  };

  const handleAddressChange = (text: string) => {
    setCustomerAddress(text);
    setOldAddressWarning(detectOldAddress(text));
  };

  const handleProvinceSelect = (province: string) => {
    setCustomerProvince(province);
    setCustomerWard("");
    setCustomerDistrict("");
    setAddressPickerField(null);
    if (addressLevel === "3level") {
      const match = oldProvinces.find((p) => p.name === province);
      setOldProvinceCode(match?.code ?? null);
      setOldDistrictCode(null);
    }
  };

  const handleDistrictSelect = (district: string) => {
    setCustomerDistrict(district);
    setCustomerWard("");
    setAddressPickerField(null);
    const match = oldDistricts.find((d) => d.name === district);
    setOldDistrictCode(match?.code ?? null);
  };

  const handleWardSelect = (ward: string) => {
    setCustomerWard(ward);
    setAddressPickerField(null);
  };

  // Calculations
  const allItems = [...items, ...giftItems];
  const getItemPrice = (item: DraftItem) => {
    if (item.selectedSize) {
      return item.product.sizes?.find((s) => s.name === item.selectedSize)?.price ?? item.product.price;
    }
    return item.product.price;
  };
  const subtotal = items.reduce((s, i) => s + getItemPrice(i) * i.quantity, 0);
  const discountNum = parseNumber(discountValue);
  const discountAmount = discountType === "percent" ? subtotal * (discountNum / 100) : discountNum;
  const shippingNum = parseNumber(shippingFee);
  const subtotalAfterDiscount = Math.max(0, subtotal - discountAmount);

  const freeShippingQualifies = Boolean(
    appSettings?.freeShippingEnabled &&
    subtotalAfterDiscount >= (appSettings?.freeShippingThreshold ?? 0) &&
    (appSettings?.freeShippingPaymentMethod === "both" ||
     (appSettings?.freeShippingPaymentMethod === "cod" && paymentMethod === "cod") ||
     (appSettings?.freeShippingPaymentMethod === "paid" && paymentMethod !== "cod")),
  );

  const total = subtotalAfterDiscount + (freeShippingQualifies ? 0 : shippingNum);
  const depositNum = parseNumber(deposit);
  const platformFeeNum = parseNumber(platformFeeValue);
  const platformFeeAmount = platformFeeType === "percent"
    ? total * (platformFeeNum / 100)
    : platformFeeNum;

  // Size status (computed once, used in UI + save)
  const allDraftItems = [...items, ...giftItems];
  const hasSizedProducts = allDraftItems.some((i) => (i.product.sizes ?? []).length > 0);
  const hasUnselectedSize = allDraftItems.some((i) => (i.product.sizes ?? []).length > 0 && !i.selectedSize);
  const sizeAllGood = hasSizedProducts && sizeConfirmed && !hasUnselectedSize;
  const netRevenue = total - platformFeeAmount;

  // Price rounding for display
  const displayTotal = (appSettings?.priceRoundingEnabled && orderType === "normal")
    ? settingsService.applyRounding(total, appSettings.priceRoundingMode)
    : total;

  const handleSave = async () => {
    if (!customerName.trim()) {
      alert("Vui lòng nhập tên khách hàng");
      return;
    }
    const effectiveMissingSize = hasSizedProducts && (hasUnselectedSize || !sizeConfirmed);

    setSaving(true);
    try {
      const data = {
        orderCode: orderCode.trim() || undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        customerProvince: customerProvince.trim(),
        customerDistrict: customerDistrict.trim(),
        customerWard: customerWard.trim(),
        notes: notes.trim(),
        paymentMethod,
        discountType,
        discountValue: discountNum,
        shippingFee: freeShippingQualifies ? 0 : shippingNum,
        orderType,
        platformFeeType,
        platformFeeValue: platformFeeNum,
        deposit: depositNum,
        hasMissingSize: effectiveMissingSize,
        sizeConfirmed,
        items: allItems.map((i) => {
          const sizePrice = i.selectedSize
            ? (i.product.sizes?.find((s) => s.name === i.selectedSize)?.price ?? i.product.price)
            : i.product.price;
          return {
            productId: i.product.id,
            quantity: i.quantity,
            unitPrice: i.isGift ? 0 : sizePrice,
            originalUnitPrice: i.isGift ? 0 : sizePrice,
            isGift: i.isGift,
            productName: i.product.name,
            productSku: i.product.sku,
            productColor: i.product.color,
            productSize: i.selectedSize || i.product.size,
            productImageUri: i.product.imageUri,
            costPrice: i.product.costPrice,
            ...(i.selectedSize ? { selectedSize: i.selectedSize } : {}),
          };
        }),
      };

      if (editId) {
        // If editing a confirmed+ order, adjust stock for item changes
        if (editingConfirmedOrder) {
          const oldItems = originalItemsRef.current;
          const newItems = data.items.filter((i) => !i.isGift);

          // Build quantity maps: key → quantity
          const oldMap = new Map<string, number>();
          for (const i of oldItems) {
            const key = i.selectedSize ? `${i.productId}::${i.selectedSize}` : i.productId;
            oldMap.set(key, (oldMap.get(key) ?? 0) + i.quantity);
          }
          const newMap = new Map<string, number>();
          for (const i of newItems) {
            const key = i.selectedSize ? `${i.productId}::${i.selectedSize}` : i.productId;
            newMap.set(key, (newMap.get(key) ?? 0) + i.quantity);
          }

          // Items to restore (removed or reduced quantity)
          const toRestore: { productId: string; quantity: number; selectedSize?: string }[] = [];
          // Items to deduct (added or increased quantity)
          const toDeduct: { productId: string; quantity: number; selectedSize?: string }[] = [];

          // Check old items: if removed or reduced
          for (const [key, oldQty] of oldMap) {
            const newQty = newMap.get(key) ?? 0;
            const [productId, selectedSize] = key.includes('::') ? key.split('::') : [key, undefined];
            if (newQty < oldQty) {
              toRestore.push({ productId, quantity: oldQty - newQty, selectedSize });
            }
          }
          // Check new items: if added or increased
          for (const [key, newQty] of newMap) {
            const oldQty = oldMap.get(key) ?? 0;
            const [productId, selectedSize] = key.includes('::') ? key.split('::') : [key, undefined];
            if (newQty > oldQty) {
              toDeduct.push({ productId, quantity: newQty - oldQty, selectedSize });
            }
          }

          // Restore stock for removed/reduced items
          if (toRestore.length > 0) {
            await inventoryService.restoreStock(
              toRestore.map((i) => ({
                id: '', orderId: '', productId: i.productId, quantity: i.quantity,
                unitPrice: 0, originalUnitPrice: 0, isGift: false, createdAt: 0,
                productName: '', productSku: '', productColor: '', productSize: '',
                productImageUri: null, currentStock: 0, costPrice: 0, isExchangeReturn: false,
                selectedSize: i.selectedSize,
              })),
            );
          }
          // Deduct stock for added/increased items
          if (toDeduct.length > 0) {
            const { success } = await inventoryService.deductStock(
              toDeduct.map((i) => ({
                id: '', orderId: '', productId: i.productId, quantity: i.quantity,
                unitPrice: 0, originalUnitPrice: 0, isGift: false, createdAt: 0,
                productName: '', productSku: '', productColor: '', productSize: '',
                productImageUri: null, currentStock: 0, costPrice: 0, isExchangeReturn: false,
                selectedSize: i.selectedSize,
              })),
            );
            if (!success) {
              alert("Không đủ tồn kho cho sản phẩm mới thêm. Vui lòng kiểm tra lại.");
              setSaving(false);
              return;
            }
          }
        }

        await orderService.update(editId, data);
        await orderService.clearEditingBy(editId, sessionIdRef.current);
        router.push(`/orders/${editId}`);
      } else {
        const order = await orderService.create(data);
        router.push(`/orders/${order.id}`);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      alert(`Không thể lưu đơn hàng: ${msg}`);
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 pb-24 lg:pb-8 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <button onClick={() => router.push("/orders")} className="text-sm text-muted hover:text-gray-700">
          ← Quay lại
        </button>
        <h1 className="text-lg font-bold text-gray-900">
          {editId ? "Chỉnh sửa đơn hàng" : "Tạo đơn hàng mới"}
        </h1>
        <div className="w-16" />
      </div>

      {/* Order type */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 space-y-3">
        <h3 className="text-sm font-bold text-gray-900">Loại đơn hàng</h3>
        <div className="flex gap-2">
          {ORDER_TYPES.map((t) => (
            <button
              key={t.value}
              onClick={() => setOrderType(t.value)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                orderType === t.value
                  ? "bg-primary text-white"
                  : "bg-gray-100 text-gray-500 hover:bg-gray-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Customer info */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 space-y-3">
        <h3 className="text-sm font-bold text-gray-900">Thông tin khách hàng</h3>

        {/* Inline auto-fill */}
        <div className="bg-gray-50 rounded-lg p-3 space-y-2">
          <p className="text-xs text-muted">
            Dán thông tin khách (tên, SĐT, địa chỉ) từ Zalo/Facebook:
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                if (addressLevel === "2level") return;
                setAddressLevel("2level");
                setCustomerDistrict("");
                setOldProvinceCode(null);
                setOldDistrictCode(null);
                if (autoFillText.trim()) {
                  handleAutoFill(autoFillText, "2level");
                  setAutoFillText("");
                } else if (customerAddress) {
                  const addrResult = lookupAddress(customerAddress);
                  if (addrResult.province) setCustomerProvince(addrResult.province);
                  if (addrResult.ward) setCustomerWard(addrResult.ward);
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                addressLevel === "2level"
                  ? "bg-primary text-white"
                  : "bg-white text-gray-500 border border-gray-200 hover:bg-gray-100"
              }`}
            >
              Địa chỉ MỚI (2 cấp)
            </button>
            <button
              type="button"
              onClick={async () => {
                if (addressLevel === "3level") return;
                setAddressLevel("3level");
                setCustomerWard("");
                setCustomerDistrict("");
                if (autoFillText.trim()) {
                  handleAutoFill(autoFillText, "3level");
                  setAutoFillText("");
                } else if (customerAddress) {
                  const provinces = oldProvinces.length > 0 ? oldProvinces : await getOldProvinces();
                  if (oldProvinces.length === 0) setOldProvinces(provinces);
                  const addrResult = lookupAddress(customerAddress);
                  const pMatch = matchOldProvince(provinces, addrResult.province || customerAddress);
                  if (pMatch) {
                    setCustomerProvince(pMatch.name);
                    setOldProvinceCode(pMatch.code);
                    const wardHint = addrResult.ward ? stripDistrictFromWard(addrResult.ward) : '';
                    const found = wardHint ? await findDistrictByWard(pMatch.code, wardHint) : null;
                    if (found) {
                      const districts = await getOldDistricts(pMatch.code);
                      setOldDistricts(districts);
                      setCustomerDistrict(found.district.name);
                      setOldDistrictCode(found.district.code);
                      const wards = await getOldWards(found.district.code);
                      setOldWards(wards);
                      setCustomerWard(found.ward.name);
                    } else {
                      const districts = await getOldDistricts(pMatch.code);
                      setOldDistricts(districts);
                    }
                  }
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                addressLevel === "3level"
                  ? "bg-amber-500 text-white"
                  : "bg-white text-gray-500 border border-gray-200 hover:bg-gray-100"
              }`}
            >
              Địa chỉ CŨ (3 cấp)
            </button>
          </div>
          <textarea
            value={autoFillText}
            onChange={(e) => setAutoFillText(e.target.value)}
            placeholder={"VD:\nNguyễn Văn A\n0901234567\n123 đường ABC, Phường 1, TP. Hồ Chí Minh"}
            rows={4}
            className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none"
          />
          <button
            onClick={() => {
              if (!autoFillText.trim()) return;
              handleAutoFill(autoFillText, addressLevel);
              setAutoFillText("");
            }}
            disabled={!autoFillText.trim()}
            className="w-full py-2.5 rounded-lg text-xs font-bold text-white bg-primary hover:bg-primary-hover disabled:opacity-50"
          >
            Tự động điền
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-muted font-medium">Mã đơn hàng</label>
            <input
              value={orderCode}
              onChange={(e) => setOrderCode(e.target.value)}
              placeholder="VD: DH001"
              className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
          </div>
          <div>
            <label className="text-xs text-muted font-medium">Tên khách hàng *</label>
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Tên khách hàng"
              className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
          </div>
          <div>
            <label className="text-xs text-muted font-medium">Số điện thoại</label>
            <input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="0900 000 000"
              type="tel"
              className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs text-muted font-medium">Địa chỉ</label>
            <input
              value={customerAddress}
              onChange={(e) => handleAddressChange(e.target.value)}
              placeholder="Địa chỉ giao hàng"
              className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            />
            {oldAddressWarning && (
              <div className="mt-2 bg-red-50 border border-red-300 rounded-lg px-3 py-2">
                <p className="text-xs font-semibold text-red-600">Địa chỉ cũ (trước sát nhập)</p>
                <p className="text-xs text-red-600 mt-0.5">{oldAddressWarning.message}</p>
                {oldAddressWarning.newProvince && (
                  <div className="bg-orange-50 rounded-md px-2 py-1.5 mt-1.5">
                    <p className="text-xs text-orange-700 font-medium">
                      Gợi ý: Tỉnh/TP mới là &quot;{oldAddressWarning.newProvince}&quot;
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
          <div>
            <label className="text-xs text-muted font-medium">Tỉnh/Thành phố</label>
            <button
              onClick={() => setAddressPickerField("province")}
              className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-left flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <span className={customerProvince ? "text-gray-900" : "text-gray-400"}>
                {customerProvince || "Chọn tỉnh/thành phố"}
              </span>
              <span className="text-gray-400 text-xs">▼</span>
            </button>
          </div>
          {addressLevel === "3level" && (
            <div>
              <label className="text-xs text-muted font-medium">Quận/Huyện</label>
              <button
                onClick={() => customerProvince && setAddressPickerField("district")}
                disabled={!customerProvince}
                className={`mt-1 w-full bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-sm text-left flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-amber-300/50 ${!customerProvince ? "opacity-50 cursor-not-allowed" : ""}`}
              >
                <span className={customerDistrict ? "text-gray-900" : "text-gray-400"}>
                  {customerDistrict || (customerProvince ? "Chọn quận/huyện" : "Chọn tỉnh trước")}
                </span>
                <span className="text-gray-400 text-xs">▼</span>
              </button>
            </div>
          )}
          <div>
            <label className="text-xs text-muted font-medium">Phường/Xã/Ấp</label>
            <button
              onClick={() => {
                if (addressLevel === "3level") {
                  if (customerDistrict) setAddressPickerField("ward");
                } else {
                  if (customerProvince) setAddressPickerField("ward");
                }
              }}
              disabled={addressLevel === "3level" ? !customerDistrict : !customerProvince}
              className={`mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-left flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-primary/20 ${(addressLevel === "3level" ? !customerDistrict : !customerProvince) ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              <span className={customerWard ? "text-gray-900" : "text-gray-400"}>
                {customerWard || (addressLevel === "3level"
                  ? (customerDistrict ? "Chọn phường/xã" : "Chọn quận/huyện trước")
                  : (customerProvince ? "Chọn phường/xã/ấp" : "Chọn tỉnh trước"))}
              </span>
              <span className="text-gray-400 text-xs">▼</span>
            </button>
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs text-muted font-medium">Ghi chú</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ghi chú cho đơn hàng..."
              rows={2}
              className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none"
            />
          </div>
        </div>
      </div>

      {/* Products */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-gray-900">Sản phẩm ({items.length})</h3>
          {!isExchangeOrder && (
            <div className="flex gap-3">
              <button
                onClick={() => setCatalogPasteVisible(true)}
                className="text-xs font-semibold text-orange-500 hover:underline"
              >
                Dán đơn catalog
              </button>
              <button
                onClick={() => setPickerVisible(true)}
                className="text-xs font-semibold text-primary hover:underline"
              >
                + Thêm sản phẩm
              </button>
            </div>
          )}
          </div>
          {/* Size confirmation toggle */}
          {hasSizedProducts && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSizeConfirmed(false)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  !sizeConfirmed
                    ? 'bg-orange-500 text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                Chưa đúng size
              </button>
              <button
                type="button"
                onClick={() => setSizeConfirmed(true)}
                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  sizeConfirmed
                    ? 'bg-green-500 text-white'
                    : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                }`}
              >
                Đã đúng size
              </button>
            </div>
          )}
          {effectiveMissingSize && (
            <p className="text-xs text-orange-600 font-medium mt-1">
              ⚠ Có sản phẩm chưa chọn size{hasUnselectedSize ? '' : ' (chưa xác nhận)'}
            </p>
          )}
        </div>

        {items.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-sm text-muted">Chưa có sản phẩm nào</p>
            {!isExchangeOrder && (
              <button
                onClick={() => setPickerVisible(true)}
                className="mt-2 text-sm font-semibold text-primary hover:underline"
              >
                Thêm sản phẩm
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-gray-50">
            {items.map((item) => {
              const key = itemKey(item);
              const price = getItemPrice(item);
              return (
                <div key={key} className="px-5 py-3 flex items-start gap-3">
                  {item.product.imageUri ? (
                    <img
                      src={item.product.imageUri}
                      alt={item.product.name}
                      className="w-10 h-10 rounded-lg object-cover bg-gray-100 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                      <span className="text-gray-400 text-xs">📦</span>
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{item.product.name}</p>
                    <p className="text-xs text-muted">
                      {[item.product.color, item.selectedSize || item.product.size].filter(Boolean).join(" | ")}
                    </p>
                    <p className="text-xs text-primary font-semibold mt-0.5">
                      {formatVND(price)}
                    </p>
                    {/* Size selector dropdown for sized products */}
                    {(item.product.sizes ?? []).length > 0 && (
                      <select
                        value={item.selectedSize ?? ""}
                        onChange={(e) => setItemSize(item.product.id, e.target.value)}
                        className={`mt-1.5 w-full text-xs font-medium rounded-lg px-2.5 py-1.5 border transition-colors appearance-none bg-no-repeat bg-[length:12px] bg-[right_8px_center] ${
                          item.selectedSize
                            ? "bg-blue-50 text-primary border-primary"
                            : "bg-gray-50 text-gray-500 border-orange-400"
                        }`}
                        style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236B7280' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")` }}
                      >
                        <option value="" disabled>Chọn size...</option>
                        {item.product.sizes.filter((s) => s.stock > 0).map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name} — tồn: {s.stock} — {formatVND(s.price)}
                          </option>
                        ))}
                      </select>
                    )}
                    <div className="flex items-center gap-3 mt-1.5">
                      <div className="flex items-center border border-gray-200 rounded-lg">
                        <button
                          onClick={() => updateQuantity(key, -1)}
                          className="px-2.5 py-1 text-gray-500 hover:bg-gray-50 text-sm"
                        >
                          -
                        </button>
                        <span className="px-2 text-sm font-semibold min-w-[24px] text-center">
                          {item.quantity}
                        </span>
                        <button
                          onClick={() => updateQuantity(key, 1)}
                          className="px-2.5 py-1 text-gray-500 hover:bg-gray-50 text-sm"
                        >
                          +
                        </button>
                      </div>
                      <button
                        onClick={() => removeItem(key)}
                        className="text-xs text-red-400 hover:text-red-600"
                      >
                        Xóa
                      </button>
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-gray-900 shrink-0">
                    {formatVND(price * item.quantity)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Gift Items */}
      {appSettings?.giftItemsEnabled && (
        <div className="bg-white rounded-xl shadow-sm border border-green-100 overflow-hidden">
          <div className="px-5 py-3 border-b border-green-100 flex items-center justify-between bg-green-50/50">
            <h3 className="text-sm font-bold text-green-600">Quà tặng kèm ({giftItems.length})</h3>
            {!isExchangeOrder && (
              <button
                onClick={() => setGiftPickerVisible(true)}
                className="text-xs font-semibold text-green-600 hover:underline"
              >
                + Thêm quà tặng
              </button>
            )}
          </div>

          {giftItems.length === 0 ? (
            <div className="px-5 py-6 text-center">
              <p className="text-sm text-muted">Chưa có quà tặng</p>
              {!isExchangeOrder && (
                <button
                  onClick={() => setGiftPickerVisible(true)}
                  className="mt-1.5 text-sm font-semibold text-green-600 hover:underline"
                >
                  Thêm quà tặng
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-green-50">
              {giftItems.map((item) => {
                const key = itemKey(item);
                return (
                  <div key={key} className="px-5 py-3 flex items-start gap-3">
                    {item.product.imageUri ? (
                      <img
                        src={item.product.imageUri}
                        alt={item.product.name}
                        className="w-10 h-10 rounded-lg object-cover bg-gray-100 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center shrink-0">
                        <span className="text-gray-400 text-xs">🎁</span>
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{item.product.name}</p>
                      <p className="text-xs text-muted">
                        {[item.product.color, item.selectedSize || item.product.size].filter(Boolean).join(" | ")}
                      </p>
                      <p className="text-xs text-green-600 font-semibold mt-0.5">Quà tặng</p>
                      {(item.product.sizes ?? []).length > 0 && (
                        <select
                          value={item.selectedSize ?? ""}
                          onChange={(e) => setGiftItemSize(item.product.id, e.target.value)}
                          className={`mt-1.5 w-full text-xs font-medium rounded-lg px-2.5 py-1.5 border transition-colors appearance-none bg-no-repeat bg-[length:12px] bg-[right_8px_center] ${
                            item.selectedSize
                              ? "bg-green-50 text-green-700 border-green-400"
                              : "bg-gray-50 text-gray-500 border-orange-400"
                          }`}
                          style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236B7280' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")` }}
                        >
                          <option value="" disabled>Chọn size...</option>
                          {item.product.sizes.filter((s) => s.stock > 0).map((s) => (
                            <option key={s.name} value={s.name}>
                              {s.name} — tồn: {s.stock}
                            </option>
                          ))}
                        </select>
                      )}
                      <div className="flex items-center gap-3 mt-1.5">
                        <div className="flex items-center border border-gray-200 rounded-lg">
                          <button
                            onClick={() => updateGiftQuantity(key, -1)}
                            className="px-2.5 py-1 text-gray-500 hover:bg-gray-50 text-sm"
                          >
                            -
                          </button>
                          <span className="px-2 text-sm font-semibold min-w-[24px] text-center">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => updateGiftQuantity(key, 1)}
                            className="px-2.5 py-1 text-gray-500 hover:bg-gray-50 text-sm"
                          >
                            +
                          </button>
                        </div>
                        <button
                          onClick={() => removeGiftItem(key)}
                          className="text-xs text-red-400 hover:text-red-600"
                        >
                          Xóa
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Payment method */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 space-y-3">
        <h3 className="text-sm font-bold text-gray-900">Phương thức thanh toán</h3>
        <div className="flex gap-2">
          {([["cod", "COD"], ["paid", "Đã thanh toán"]] as const).map(([val, label]) => (
            <button
              key={val}
              onClick={() => {
                setPaymentMethod(val);
                // Restore default shipping fee if switching away from free-shipping-qualifying method
                if (appSettings && parseNumber(shippingFee) === 0) {
                  const wouldQualifyFree = Boolean(
                    appSettings.freeShippingEnabled &&
                    subtotalAfterDiscount >= appSettings.freeShippingThreshold &&
                    (appSettings.freeShippingPaymentMethod === "both" ||
                      (appSettings.freeShippingPaymentMethod === "cod" && val === "cod") ||
                      (appSettings.freeShippingPaymentMethod === "paid" && val !== "cod")),
                  );
                  if (!wouldQualifyFree && appSettings.defaultShippingFeeEnabled && appSettings.defaultShippingFee > 0) {
                    setShippingFee(String(appSettings.defaultShippingFee));
                  }
                }
              }}
              className={`flex-1 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                paymentMethod === val
                  ? val === "cod"
                    ? "bg-amber-100 text-amber-800 border-2 border-amber-300"
                    : "bg-green-100 text-green-800 border-2 border-green-300"
                  : "bg-gray-100 text-gray-500 border-2 border-transparent hover:bg-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Discount & Shipping */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 space-y-3">
        <h3 className="text-sm font-bold text-gray-900">Giảm giá & Phí vận chuyển</h3>

        {/* Discount */}
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted font-medium w-20 shrink-0">Giảm giá</label>
          <div className="flex gap-1">
            {(["percent", "vnd"] as DiscountType[]).map((t) => (
              <button
                key={t}
                onClick={() => setDiscountType(t)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold ${
                  discountType === t ? "bg-primary text-white" : "bg-gray-100 text-gray-500"
                }`}
              >
                {t === "percent" ? "%" : "VND"}
              </button>
            ))}
          </div>
          <input
            value={discountType === "vnd" ? (discountValue ? formatInputNumber(discountValue) : "") : discountValue}
            onChange={(e) => setDiscountValue(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="0"
            className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>

        {/* Shipping */}
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted font-medium w-20 shrink-0">Ship</label>
          <input
            value={shippingFee ? formatInputNumber(shippingFee) : ""}
            onChange={(e) => setShippingFee(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="0"
            className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      </div>

      {/* Platform fee (TikTok / Shopee) */}
      {orderType !== "normal" && (
        <div className="bg-white rounded-xl shadow-sm border border-purple-100 p-5 space-y-3">
          <h3 className="text-sm font-bold text-purple-600">
            Phí sàn {orderType === "tiktok" ? "TikTok" : "Shopee"}
          </h3>
          <div className="flex items-center gap-2">
            <div className="flex gap-1">
              {(["percent", "vnd"] as PlatformFeeType[]).map((t) => (
                <button
                  key={t}
                  onClick={() => setPlatformFeeType(t)}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold ${
                    platformFeeType === t ? "bg-purple-600 text-white" : "bg-gray-100 text-gray-500"
                  }`}
                >
                  {t === "percent" ? "%" : "VND"}
                </button>
              ))}
            </div>
            <input
              value={platformFeeType === "vnd" ? (platformFeeValue ? formatInputNumber(platformFeeValue) : "") : platformFeeValue}
              onChange={(e) => setPlatformFeeValue(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="0"
              className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>
      )}

      {/* Summary */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 space-y-2">
        <h3 className="text-sm font-bold text-gray-900 pb-1">Tóm tắt đơn hàng</h3>
        <div className="flex justify-between text-sm">
          <span className="text-muted">Tạm tính</span>
          <span>{formatVND(subtotal)}</span>
        </div>
        {discountAmount > 0 && (
          <>
            <div className="flex justify-between text-sm">
              <span className="text-muted">Giảm giá</span>
              <span className="text-red-500">-{formatVND(discountAmount)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted">Giá sau giảm</span>
              <span className="text-green-600 font-semibold">{formatVND(subtotalAfterDiscount)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between text-sm">
          <span className="text-muted">Phí vận chuyển</span>
          {freeShippingQualifies ? (
            shippingNum > 0 ? (
              <span className="flex items-center gap-2">
                <span className="line-through text-gray-400">{formatVND(shippingNum)}</span>
                <span className="text-xs font-semibold text-green-600 bg-green-50 px-1.5 py-0.5 rounded">Miễn phí</span>
              </span>
            ) : (
              <span className="text-xs font-semibold text-green-600 bg-green-50 px-1.5 py-0.5 rounded">Miễn phí</span>
            )
          ) : shippingNum > 0 ? (
            <span>{formatVND(shippingNum)}</span>
          ) : (
            <span className="text-green-600 font-semibold">Miễn phí</span>
          )}
        </div>
        <div className="flex justify-between items-center pt-2 border-t border-gray-100">
          <span className="font-bold text-gray-900">Tổng cộng</span>
          <span className="text-xl font-bold text-primary">{formatVND(displayTotal)}</span>
        </div>
        {orderType !== "normal" && platformFeeAmount > 0 && (
          <>
            <div className="flex justify-between text-sm">
              <span className="text-muted">
                Phí sàn {orderType === "tiktok" ? "TikTok" : "Shopee"}
                {platformFeeType === "percent" ? ` (${platformFeeValue}%)` : ""}
              </span>
              <span className="text-red-500">-{formatVND(platformFeeAmount)}</span>
            </div>
            <div className="flex justify-between text-sm pt-2 border-t border-gray-100">
              <span className="font-semibold text-gray-900">Doanh thu thực tế</span>
              <span className="font-bold text-green-600">{formatVND(netRevenue)}</span>
            </div>
          </>
        )}
      </div>

      {/* Deposit */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted font-medium w-20 shrink-0">Khách cọc</label>
          <input
            value={deposit ? formatInputNumber(deposit) : ""}
            onChange={(e) => {
              const val = e.target.value.replace(/[^\d]/g, "");
              setDeposit(val);
              if (parseNumber(val) > 0) setPaymentMethod("cod");
            }}
            placeholder="0"
            className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-right focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        {depositNum > 0 && (
          <div className="flex justify-between text-sm">
            <span className="text-muted">Còn thu hộ (COD)</span>
            <span className="font-bold text-gray-900">{formatVND(Math.max(0, displayTotal - depositNum))}</span>
          </div>
        )}
      </div>

      {/* Save buttons */}
      <div className="sticky bottom-0 bg-background pt-2 pb-4 lg:pb-0 safe-area-bottom space-y-2">
        {editingConfirmedOrder ? (
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-hover disabled:opacity-50 shadow-lg"
          >
            {saving ? "Đang lưu..." : "Cập nhật đơn hàng"}
          </button>
        ) : (
          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full py-3.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary-hover disabled:opacity-50 shadow-lg"
          >
            {saving ? "Đang lưu..." : "Lưu đơn nháp"}
          </button>
        )}
      </div>

      {/* Modals */}
      <ProductPickerModal
        open={pickerVisible}
        onClose={() => setPickerVisible(false)}
        onConfirm={handlePickerConfirm}
        initialSelections={items.map((i) => ({ product: i.product, quantity: i.quantity }))}
      />

      <ProductPickerModal
        open={giftPickerVisible}
        onClose={() => setGiftPickerVisible(false)}
        onConfirm={handleGiftPickerConfirm}
        initialSelections={giftItems.map((i) => ({ product: i.product, quantity: i.quantity }))}
      />

      <AddressPickerModal
        open={addressPickerField === "province"}
        onClose={() => setAddressPickerField(null)}
        title="Chọn Tỉnh/Thành phố"
        items={addressLevel === "3level" ? oldProvinces.map((p) => p.name) : getProvinceNames()}
        onSelect={handleProvinceSelect}
      />

      {addressLevel === "3level" && (
        <AddressPickerModal
          open={addressPickerField === "district"}
          onClose={() => setAddressPickerField(null)}
          title="Chọn Quận/Huyện"
          items={oldDistricts.map((d) => d.name)}
          onSelect={handleDistrictSelect}
        />
      )}

      <AddressPickerModal
        open={addressPickerField === "ward"}
        onClose={() => setAddressPickerField(null)}
        title="Chọn Phường/Xã/Ấp"
        items={addressLevel === "3level" ? oldWards.map((w) => w.name) : (customerProvince ? getWardNames(customerProvince) : [])}
        onSelect={handleWardSelect}
      />

      {/* Catalog paste modal */}
      <Modal open={catalogPasteVisible} onClose={() => { setCatalogPasteText(""); setCatalogPasteVisible(false); }} title="Dán đơn từ catalog" size="md">
        <div className="space-y-3">
          <p className="text-xs text-muted">
            Dán tin nhắn đặt hàng từ khách (từ catalog Zalo/Facebook). Hệ thống sẽ tự nhận mã SP và số lượng.
          </p>
          <textarea
            value={catalogPasteText}
            onChange={(e) => setCatalogPasteText(e.target.value)}
            placeholder={"VD:\n- A27 - Lip trắng x1\n- L07 - Lắc tim cây L7 x2\n- A58 - Heo hồng x1"}
            rows={8}
            autoFocus
            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none"
          />
          <button
            onClick={() => handleCatalogPaste(catalogPasteText)}
            disabled={!catalogPasteText.trim()}
            className="w-full py-3 rounded-xl text-sm font-bold text-white bg-orange-500 hover:bg-orange-600 disabled:opacity-50"
          >
            Thêm sản phẩm
          </button>
        </div>
      </Modal>
    </div>
  );
}

export default function CreateOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-16">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <CreateOrderForm />
    </Suspense>
  );
}
