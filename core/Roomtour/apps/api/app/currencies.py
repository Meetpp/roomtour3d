"""The currency that a payer sees and pays in (F22).

The Room Tour 3D admin sets every price in US dollars. Razorpay gives the exchange rate to the currency
of the payer. We round the converted price up to a round number, see `Currency.price`.
The page and the Razorpay window show and charge that same amount.
"""

import logging
import time
from dataclasses import dataclass
from fractions import Fraction

from fastapi import HTTPException

from app import razorpay
from app.config import settings
from app.prices import HIGHEST
from app.store import saved_answer

logger = logging.getLogger("uvicorn.error")

HOUR = 3600
DAY = 24 * HOUR
# A price goes up to a multiple of one of these, in whole units of the currency.
STEPS = (50, 10, 5, 1)

# Every currency that Razorpay takes and has a rate for. The first two letters are its country: INR is for IN.
# https://razorpay.com/docs/payments/international-payments/#supported-currencies
CODES = frozenset(
    """
    AED ALL AMD AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BZD CAD CHF CLP CNY COP CRC
    CUP CVE CZK DJF DKK DOP DZD EGP ETB EUR FJD GBP GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR
    IQD ISK JMD JOD JPY KES KGS KHR KMF KRW KWD KYD KZT LAK LKR LRD MAD MDL MGA MKD MMK MNT MOP MUR MVR
    MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SCR SEK
    SGD SOS SZL THB TND TRY TTD TWD TZS UAH UGX USD UYU UZS VND VUV XAF XCD XOF XPF YER ZAR ZMW
    """.split()
)
# The other countries that use one of them. A country that is not here at all pays in US dollars.
_ALSO = {
    "AUD": "CC CX KI NF NR TV",
    "CHF": "LI",
    "DKK": "FO GL",
    "EUR": "AD AT AX BE BG BL CY DE EE ES FI FR GF GP GR HR IE IT LT LU LV MC ME MF MQ MT NL PM PT RE SI SK SM "
    "TF VA XK YT",
    "GBP": "GG GS IM JE TA",
    "ILS": "PS",
    "MAD": "EH",
    "NOK": "SJ",
    "NZD": "CK NU PN TK",
    "XAF": "CF CG CM GA GQ TD",
    "XCD": "AG AI DM GD KN LC MS VC",
    "XOF": "BF BJ CI GW ML NE SN TG",
    "XPF": "NC PF WF",
    "ZAR": "LS",
}
_OF_COUNTRY = {code[:2]: code for code in CODES} | {
    country: code for code, countries in _ALSO.items() for country in countries.split()
}
# Razorpay uses two decimals for all the others.
_DECIMALS = dict.fromkeys("BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split(), 0) | (
    dict.fromkeys("BHD IQD JOD KWD OMR TND".split(), 3)
)


def decimals_of(code: str) -> int:
    return _DECIMALS.get(code, 2)


@dataclass(frozen=True)
class Currency:
    code: str
    highest: int  # what Razorpay gives for HIGHEST US cents, in the smallest unit of this currency

    def price(self, cents: int) -> int:
        """A price in US cents, in the smallest unit of this currency, rounded up.

        The step is the biggest one that is not worth more than a dollar: 50 rupees, 10 baht, 1 euro.
        So a price never goes up by a dollar or more, or by one unit if that is worth more.
        """
        unit = 10 ** decimals_of(self.code)
        dollar = self.highest // (HIGHEST // 100)
        step = next((step for step in STEPS if step * unit <= dollar), STEPS[-1]) * unit
        return -(-cents * self.highest // (HIGHEST * step)) * step


DOLLARS = Currency("USD", HIGHEST)


def known_code(code: str) -> str:
    if code not in CODES:
        raise ValueError("Razorpay does not have this currency")
    return code


def currency_now(code: str) -> Currency | None:
    """This currency with the rate of Razorpay. None: there is no rate at this moment."""
    if code == DOLLARS.code:
        return DOLLARS
    if not razorpay.is_ready():
        return None
    # A rate of the test mode is far from a real one, so it must never count for another key.
    saved_as = f"razorpay:{settings.razorpay_key_id}:{HIGHEST}:{code}"
    try:
        rate = saved_answer(saved_as, HOUR, lambda: razorpay.convert(HIGHEST, code), "exchange rate")
    except HTTPException:
        logger.warning("Razorpay gives no rate for %s, so the prices are in US dollars", code)
        return None
    # If Razorpay does not answer, this is the last saved rate. Its rates are good for one day.
    return Currency(code, rate["data"]) if time.time() - rate["savedAt"] < DAY else None


def total_in(code: str, sums: dict[str, int]) -> tuple[int, set[str]]:
    """Money in several currencies as one amount in `code`, at the exchange rates of now.

    `sums` has one amount for each currency, and every amount is in the smallest unit of its currency.
    Also returns the currencies that have no rate at this moment. The amount does not include them.
    """
    total, left_out = Fraction(sums.get(code, 0)), set()
    others = {other: amount for other, amount in sums.items() if other != code}
    target = currency_now(code) if others else None
    for other, amount in others.items():
        source = currency_now(other) if target else None
        if source is None:
            left_out.add(other)
        else:
            total += Fraction(amount * target.highest, source.highest)
    return round(total), left_out


def code_for(country: str | None) -> str:
    return _OF_COUNTRY.get(country, DOLLARS.code)
