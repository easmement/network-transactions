package com.jvodev.networktransactions.web.dto;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class HostnameRegexTest {

    private static final Pattern HOSTNAME = Pattern.compile(Dtos.HOSTNAME_REGEX);

    @ParameterizedTest
    @ValueSource(strings = {
            "localhost",
            "ws-atlas-014.hq.orbitalforge.example",
            "ns1.resolvr.example",
            "a.b.c",
            "x1-2-3.example"
    })
    void acceptsValidHostnames(String host) {
        assertThat(HOSTNAME.matcher(host).matches()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "-leading.example", "trailing-.example", "double..dot", "bad host", "dot.end."})
    void rejectsInvalidHostnames(String host) {
        assertThat(HOSTNAME.matcher(host).matches()).isFalse();
    }

    @Test
    void rejectsOverlongNamesWithoutStackOverflow() {
        String longName = "a.".repeat(5_000) + "example";
        assertThat(HOSTNAME.matcher(longName).matches()).isFalse();
    }
}
