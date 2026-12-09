const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "1987" or "March 2012": the period a Time machine list covers. */
export const periodLabel = (year: number, month?: number) => (month ? `${MONTH_NAMES[month - 1]} ${year}` : `${year}`);
