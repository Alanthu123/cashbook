package io.github.alanthu123.cashbook;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;

final class ExpenseCategories {
    static final String OTHER = "其他";
    static final String UNCLASSIFIED = "未分类";
    static final List<String> DEFAULTS = Collections.unmodifiableList(Arrays.asList(
            "餐饮", "交通", "购物", "住房", "生活缴费", "医疗健康",
            "教育", "娱乐", "旅行", "人情", OTHER));

    private ExpenseCategories() {}

    static String prompt(List<String> choices) {
        return "\n所有支出都填 industryType，从这些分类中选择一个：" + new JSONArray(choices) +
                "。按消费用途分类，例如食堂选餐饮、地铁选交通。用途不明确时选其他。";
    }

    static String fromModel(String proposed, List<String> choices) {
        return choices.contains(proposed) ? proposed : OTHER;
    }
}
